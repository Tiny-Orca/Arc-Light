import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import { BufferJSON, initAuthCreds, proto } from 'bugleys';
import config from '../config.js';
import utils from './utils.js';

const MAX_CACHE = 500;
const MAX_GROUP_USERS = 1024;
const FLUSH_DELAY_MS = 1000;

export function makeBoundedKeyCache(max = 2000) {
  const map = new Map();
  return {
    get: (key) => {
      const value = map.get(key);
      if (value !== undefined) {
        map.delete(key);
        map.set(key, value);
      }
      return value;
    },
    set: (key, value) => {
      if (map.has(key)) map.delete(key);
      map.set(key, value);
      while (map.size > max) map.delete(map.keys().next().value);
    },
    del: (key) => { map.delete(key); },
    flushAll: () => map.clear(),
  };
}

export class DatabaseManager {
  #db;
  #stmts;
  #groupCache = new Map();
  #userCache = new Map();
  #subbotCache = new Map();
  #settingsCache = new Map();
  #dirtyGroups = new Set();
  #dirtyUsers = new Set();
  #lidToPn = new Map();
  #pnToLid = new Map();
  #flushTimer = null;

  constructor(dbPath = config.dbPath || './patiu.db') {
    fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
    this.#db = new DatabaseSync(dbPath);
    this.#db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA cache_size = -4000; PRAGMA temp_store = MEMORY;');
    this.#initSchema();
    this.#prepareStatements();
  }

  #initSchema() {
    this.#db.exec(`
      CREATE TABLE IF NOT EXISTS auth_state (id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS groups (jid TEXT PRIMARY KEY, settings TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS users (jid TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS user_aliases (lid TEXT PRIMARY KEY, pn TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS subbots (id TEXT PRIMARY KEY, settings TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
  }

  #prepareStatements() {
    this.#stmts = {
      getAuth: this.#db.prepare('SELECT data FROM auth_state WHERE id = ?'),
      setAuth: this.#db.prepare('INSERT INTO auth_state (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data'),
      delAuth: this.#db.prepare('DELETE FROM auth_state WHERE id = ?'),
      getGroup: this.#db.prepare('SELECT settings FROM groups WHERE jid = ?'),
      setGroup: this.#db.prepare('INSERT INTO groups (jid, settings) VALUES (?, ?) ON CONFLICT(jid) DO UPDATE SET settings = excluded.settings'),
      getUser: this.#db.prepare('SELECT data FROM users WHERE jid = ?'),
      setUser: this.#db.prepare('INSERT INTO users (jid, data) VALUES (?, ?) ON CONFLICT(jid) DO UPDATE SET data = excluded.data'),
      delUser: this.#db.prepare('DELETE FROM users WHERE jid = ?'),
      getAlias: this.#db.prepare('SELECT pn FROM user_aliases WHERE lid = ?'),
      getLidByPn: this.#db.prepare('SELECT lid FROM user_aliases WHERE pn = ?'),
      setAlias: this.#db.prepare('INSERT INTO user_aliases (lid, pn) VALUES (?, ?) ON CONFLICT(lid) DO UPDATE SET pn = excluded.pn'),
      getSubbot: this.#db.prepare('SELECT settings FROM subbots WHERE id = ?'),
      setSubbot: this.#db.prepare('INSERT INTO subbots (id, settings) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET settings = excluded.settings'),
      getSetting: this.#db.prepare('SELECT value FROM settings WHERE key = ?'),
      setSetting: this.#db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'),
    };
  }

  #readAuth(id) {
    const row = this.#stmts.getAuth.get(id);
    return row ? JSON.parse(row.data, BufferJSON.reviver) : null;
  }

  #writeAuth(id, value) {
    this.#stmts.setAuth.run(id, JSON.stringify(value, BufferJSON.replacer));
  }

  #removeAuth(id) {
    this.#stmts.delAuth.run(id);
  }

  getAuthState() {
    const creds = this.#readAuth('creds') || initAuthCreds();
    return {
      state: {
        creds,
        keys: {
          get: async (type, ids) => {
            const result = {};
            for (const id of ids) {
              let value = this.#readAuth(`keys:${type}:${id}`);
              if (type === 'app-state-sync-key' && value) {
                value = proto.Message.AppStateSyncKeyData.fromObject(value);
              }
              result[id] = value;
            }
            return result;
          },
          set: async (data) => {
            this.#db.exec('BEGIN');
            try {
              for (const [category, entries] of Object.entries(data)) {
                for (const [id, value] of Object.entries(entries)) {
                  const key = `keys:${category}:${id}`;
                  value ? this.#writeAuth(key, value) : this.#removeAuth(key);
                }
              }
              this.#db.exec('COMMIT');
            } catch (err) {
              this.#db.exec('ROLLBACK');
              throw err;
            }
          },
        },
      },
      saveCreds: async () => this.#writeAuth('creds', creds),
    };
  }

  clearAuth() {
    this.#db.exec('DELETE FROM auth_state');
  }

  #cacheSet(cache, key, value) {
    if (cache.has(key)) cache.delete(key);
    cache.set(key, value);
    while (cache.size > MAX_CACHE) {
      const oldest = cache.keys().next().value;
      if (oldest === key) break;
      if (this.#dirtyGroups.has(oldest) || this.#dirtyUsers.has(oldest)) {
        try { this.flush(); } catch { break; }
      }
      if (this.#dirtyGroups.has(oldest) || this.#dirtyUsers.has(oldest)) break;
      cache.delete(oldest);
    }
  }

  #cacheTouch(cache, key) {
    const value = cache.get(key);
    cache.delete(key);
    cache.set(key, value);
    return value;
  }

  #scheduleFlush() {
    if (this.#flushTimer) return;
    this.#flushTimer = setTimeout(() => {
      this.#flushTimer = null;
      this.flush();
    }, FLUSH_DELAY_MS);
    this.#flushTimer.unref?.();
  }

  flush() {
    if (!this.#db?.isOpen) return;
    if (!this.#dirtyGroups.size && !this.#dirtyUsers.size) return;
    this.#db.exec('BEGIN');
    try {
      for (const jid of this.#dirtyGroups) {
        const data = this.#groupCache.get(jid);
        if (data) this.#stmts.setGroup.run(jid, JSON.stringify(data));
      }
      for (const jid of this.#dirtyUsers) {
        const data = this.#userCache.get(jid);
        if (data) this.#stmts.setUser.run(jid, JSON.stringify(data));
      }
      this.#db.exec('COMMIT');
      this.#dirtyGroups.clear();
      this.#dirtyUsers.clear();
    } catch (err) {
      this.#db.exec('ROLLBACK');
      throw err;
    }
  }

  getGroup(jid) {
    if (this.#groupCache.has(jid)) return this.#cacheTouch(this.#groupCache, jid);
    const row = this.#stmts.getGroup.get(jid);
    const defaults = {
      antilink: false,
      antibot: false,
      welcome: true,
      bye: true,
      banned: false,
      botDisabled: false,
      disabledBots: [],
      primaryBot: null,
    };
    const data = row ? { ...defaults, ...JSON.parse(row.settings) } : defaults;
    this.#cacheSet(this.#groupCache, jid, data);
    return data;
  }

  updateGroup(jid, patch) {
    const updated = { ...this.getGroup(jid), ...patch };
    this.#cacheSet(this.#groupCache, jid, updated);
    this.#stmts.setGroup.run(jid, JSON.stringify(updated));
    this.#dirtyGroups.delete(jid);
    return updated;
  }

  recordActivity(groupJid, userJid, msgType) {
    const group = this.getGroup(groupJid);
    if (!group.users) group.users = {};
    let entry = group.users[userJid];
    if (!entry) {
      const keys = Object.keys(group.users);
      if (keys.length >= MAX_GROUP_USERS) {
        let victim = null;
        let victimLast = Infinity;
        let victimMsgs = Infinity;
        for (const k of keys) {
          const e = group.users[k];
          const last = e?.last || 0;
          const msgs = e?.messages || 0;
          if (last < victimLast || (last === victimLast && msgs < victimMsgs)) {
            victim = k; victimLast = last; victimMsgs = msgs;
          }
        }
        if (victim) delete group.users[victim];
      }
      entry = { messages: 0 };
      group.users[userJid] = entry;
    }
    entry.messages = (entry.messages || 0) + 1;
    entry[msgType] = (entry[msgType] || 0) + 1;
    entry.last = Date.now();
    this.#dirtyGroups.add(groupJid);
    this.#scheduleFlush();
  }

  #getRawUser(key) {
    if (this.#userCache.has(key)) return this.#cacheTouch(this.#userCache, key);
    const row = this.#stmts.getUser.get(key);
    const data = { banned: false, warnings: 0, commandsUsed: 0, ...(row ? JSON.parse(row.data) : null) };
    this.#cacheSet(this.#userCache, key, data);
    return data;
  }

  #mergeUsers(a, b) {
    const out = { ...b, ...a, banned: Boolean(a.banned || b.banned), warnings: (a.warnings || 0) + (b.warnings || 0), commandsUsed: (a.commandsUsed || 0) + (b.commandsUsed || 0) };
    if (a.coins !== undefined || b.coins !== undefined) out.coins = (a.coins || 0) + (b.coins || 0);
    for (const k of ['streak', 'lastDaily', 'workCooldown', 'crimeCooldown', 'pptCd']) {
      if (a[k] !== undefined || b[k] !== undefined) out[k] = Math.max(a[k] || 0, b[k] || 0);
    }
    return out;
  }

  resolveUserId(jid) {
    const n = utils.normalizeJid(jid);
    if (!utils.isLid(n)) return n;
    if (this.#lidToPn.has(n)) return this.#lidToPn.get(n) || n;
    const row = this.#stmts.getAlias.get(n);
    const pn = row?.pn ? utils.normalizeJid(row.pn) : null;
    this.#lidToPn.set(n, pn);
    if (pn) this.#pnToLid.set(pn, n);
    return pn || n;
  }

  getLidForPn(pn) {
    const n = utils.normalizeJid(pn);
    if (!utils.isPn(n)) return null;
    if (this.#pnToLid.has(n)) return this.#pnToLid.get(n) || null;
    const row = this.#stmts.getLidByPn.get(n);
    const lid = row?.lid ? utils.normalizeJid(row.lid) : null;
    this.#pnToLid.set(n, lid);
    if (lid) this.#lidToPn.set(lid, n);
    return lid;
  }

  linkUser(pnRaw, lidRaw) {
    const pn = utils.normalizeJid(pnRaw), lid = utils.normalizeJid(lidRaw);
    if (!utils.isPn(pn) || !utils.isLid(lid)) return pn || lid || '';
    if (this.#lidToPn.get(lid) === pn) return pn;
    this.#stmts.setAlias.run(lid, pn);
    this.#lidToPn.set(lid, pn);
    this.#pnToLid.set(pn, lid);
    const row = this.#userCache.get(lid) || this.#stmts.getUser.get(lid);
    const lidRow = row?.data ? JSON.parse(row.data) : row;
    if (lidRow) {
      const merged = this.#mergeUsers(this.#getRawUser(pn), lidRow);
      this.#cacheSet(this.#userCache, pn, merged);
      this.#stmts.setUser.run(pn, JSON.stringify(merged));
      this.#dirtyUsers.delete(pn);
      this.#userCache.delete(lid);
      this.#dirtyUsers.delete(lid);
      this.#stmts.delUser.run(lid);
    }
    return pn;
  }

  getUser(jid) {
    return this.#getRawUser(this.resolveUserId(jid));
  }

  updateUser(jid, patch) {
    const key = this.resolveUserId(jid);
    const updated = { ...this.#getRawUser(key), ...patch };
    this.#cacheSet(this.#userCache, key, updated);
    this.#stmts.setUser.run(key, JSON.stringify(updated));
    this.#dirtyUsers.delete(key);
    return updated;
  }

  recordCommand(jid) {
    const key = this.resolveUserId(jid);
    const user = this.#getRawUser(key);
    user.commandsUsed = (user.commandsUsed || 0) + 1;
    this.#dirtyUsers.add(key);
    this.#scheduleFlush();
  }

  getSubbot(id) {
    if (!id) return { selfMode: false };
    if (this.#subbotCache.has(id)) return this.#cacheTouch(this.#subbotCache, id);
    const row = this.#stmts.getSubbot.get(id);
    const defaults = { selfMode: false };
    const data = row ? { ...defaults, ...JSON.parse(row.settings) } : defaults;
    this.#cacheSet(this.#subbotCache, id, data);
    return data;
  }

  updateSubbot(id, patch) {
    if (!id) return { selfMode: false };
    const updated = { ...this.getSubbot(id), ...patch };
    this.#cacheSet(this.#subbotCache, id, updated);
    this.#stmts.setSubbot.run(id, JSON.stringify(updated));
    return updated;
  }

  getBotSettings() {
    if (this.#settingsCache.has('bot')) return this.#settingsCache.get('bot');
    const row = this.#stmts.getSetting.get('bot');
    const defaults = { antiprivado: false };
    const data = row ? { ...defaults, ...JSON.parse(row.value) } : defaults;
    this.#settingsCache.set('bot', data);
    return data;
  }

  updateBotSettings(patch) {
    const updated = { ...this.getBotSettings(), ...patch };
    this.#settingsCache.set('bot', updated);
    this.#stmts.setSetting.run('bot', JSON.stringify(updated));
    return updated;
  }

  close() {
    clearTimeout(this.#flushTimer);
    this.#flushTimer = null;
    try { this.flush(); } catch {}
    if (this.#db?.isOpen) this.#db.close();
  }
}

export default new DatabaseManager();
