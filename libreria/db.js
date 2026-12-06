import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import { BufferJSON, initAuthCreds, proto } from 'bugleys';
import config from '../config.js';

export class DatabaseManager {
  #db;
  #stmts;

  constructor(dbPath = config.dbPath || './patiu.db') {
    fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
    this.#db = new DatabaseSync(dbPath);
    this.#db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
    this.#initSchema();
    this.#prepareStatements();
  }

  #initSchema() {
    this.#db.exec(`
      CREATE TABLE IF NOT EXISTS auth_state (id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS groups (jid TEXT PRIMARY KEY, settings TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS users (jid TEXT PRIMARY KEY, data TEXT NOT NULL);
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

  getGroup(jid) {
    const row = this.#stmts.getGroup.get(jid);
    const defaults = { antilink: false, welcome: true, bye: true, banned: false };
    return row ? { ...defaults, ...JSON.parse(row.settings) } : defaults;
  }

  updateGroup(jid, patch) {
    const updated = { ...this.getGroup(jid), ...patch };
    this.#stmts.setGroup.run(jid, JSON.stringify(updated));
    return updated;
  }

  getUser(jid) {
    const row = this.#stmts.getUser.get(jid);
    const defaults = { banned: false, warnings: 0, commandsUsed: 0 };
    return row ? { ...defaults, ...JSON.parse(row.data) } : defaults;
  }

  updateUser(jid, patch) {
    const updated = { ...this.getUser(jid), ...patch };
    this.#stmts.setUser.run(jid, JSON.stringify(updated));
    return updated;
  }

  close() {
    if (this.#db?.isOpen) this.#db.close();
  }
}

export default new DatabaseManager();
