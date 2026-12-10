import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestWaWebVersion,
  makeCacheableSignalKeyStore,
  useMultiFileAuthState,
} from 'bugleys';
import pino from 'pino';
import fs from 'fs';
import { rm } from 'fs/promises';
import path from 'path';
import db, { makeBoundedKeyCache } from './db.js';
import serializer from './utils2.js';
import utils from './utils.js';

const SUBS_DIR = path.resolve('./Sessions/Subs');
const SUB_MSG_LIMIT = 50;
const MAX_RETRIES = 5;
const CODE_TIMEOUT_MS = 30_000;
const LINK_TIMEOUT_MS = 90_000;
const VERSION_TTL_MS = 60 * 60 * 1000;

const logger = pino({ level: 'silent' });
const onlyDigits = v => String(v ?? '').replace(/\D/g, '');

let cachedVersion = { value: null, expiresAt: 0 };

async function getSharedVersion() {
  if (cachedVersion.value && Date.now() < cachedVersion.expiresAt) return cachedVersion.value;
  try {
    const { version } = await fetchLatestWaWebVersion();
    cachedVersion = { value: version, expiresAt: Date.now() + VERSION_TTL_MS };
    return version;
  } catch {
    return cachedVersion.value || undefined;
  }
}

class SubbotClient {
  #sock = null;
  #msgStore = new Map();
  #sentIds = new Set();
  #saveTimer = null;
  #reconnectTimer = null;
  #codeTimer = null;
  #linkTimer = null;
  #retryCount = 0;
  #isClosing = false;
  #stats = { startedAt: null, messagesIn: 0, messagesOut: 0, reconnects: 0 };

  constructor(manager, id, sessionDir) {
    this.manager = manager;
    this.id = id;
    this.sessionDir = sessionDir;
    this.isSubbot = true;
    this.connected = false;
  }

  get sock() { return this.#sock; }
  get db() { return db; }
  get subbots() { return this.manager; }
  get number() { return onlyDigits(this.#sock?.user?.id?.split(':')[0] || this.id); }
  get jid() { return this.number ? `${this.number}@s.whatsapp.net` : ''; }
  get selfMode() { return Boolean(db.getSubbot(this.id)?.selfMode); }
  setSelfMode(enabled) {
    db.updateSubbot(this.id, { selfMode: Boolean(enabled) });
    return this.selfMode;
  }
  get stats() {
    return {
      ...this.#stats,
      uptimeMs: this.#stats.startedAt ? Date.now() - this.#stats.startedAt : 0,
    };
  }

  #remember(key, message) {
    this.#msgStore.set(`${key.remoteJid}:${key.id}`, message);
    if (this.#msgStore.size > SUB_MSG_LIMIT) {
      this.#msgStore.delete(this.#msgStore.keys().next().value);
    }
  }

  getMessage(key) {
    return this.#msgStore.get(`${key.remoteJid}:${key.id}`);
  }

  async send(jid, content, options = {}) {
    if (!this.#sock) throw new Error('Sub-Bot no conectado');
    const res = await this.#sock.sendMessage(jid, content, {
      messageId: utils.generateBotId(),
      ...options,
    });
    if (res?.key?.id) {
      this.#sentIds.add(res.key.id);
      if (this.#sentIds.size > 200) this.#sentIds.delete(this.#sentIds.values().next().value);
    }
    if (res?.message) this.#remember(res.key, res.message);
    this.#stats.messagesOut++;
    return res;
  }

  #clearTimers() {
    clearTimeout(this.#reconnectTimer);
    clearTimeout(this.#codeTimer);
    clearTimeout(this.#linkTimer);
    clearTimeout(this.#saveTimer);
    this.#reconnectTimer = this.#codeTimer = this.#linkTimer = this.#saveTimer = null;
  }

  #destroySocket() {
    const old = this.#sock;
    if (!old) return;
    this.#sock = null;
    this.connected = false;
    try { old.ev.removeAllListeners(); } catch {}
    try { old.ws?.close(); } catch {}
    try { old.end?.(undefined); } catch {}
  }

  async start(callbacks = {}) {
    if (this.#isClosing) return;
    this.#destroySocket();

    const version = await getSharedVersion();
    if (this.#isClosing) return;

    const { state, saveCreds: rawSaveCreds } = await useMultiFileAuthState(this.sessionDir);
    if (this.#isClosing) return;

    const isRegistered = Boolean(state.creds?.registered || state.creds?.account);
    const flushCreds = () => {
      clearTimeout(this.#saveTimer);
      this.#saveTimer = null;
      return rawSaveCreds().catch(() => {});
    };
    const saveCreds = () => {
      if (!this.connected) return flushCreds();
      clearTimeout(this.#saveTimer);
      this.#saveTimer = setTimeout(() => {
        this.#saveTimer = null;
        rawSaveCreds().catch(() => {});
      }, 2000);
      this.#saveTimer.unref?.();
    };

    const sock = makeWASocket({
      ...(version && { version }),
      logger,
      browser: Browsers.macOS('Chrome'),
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, logger, makeBoundedKeyCache()),
      },
      markOnlineOnConnect: false,
      syncFullHistory: false,
      shouldSyncHistoryMessage: () => false,
      fireInitQueries: false,
      generateHighQualityLinkPreview: false,
      emitOwnEvents: false,
      keepAliveIntervalMs: 30000,
      connectTimeoutMs: 25000,
      shouldIgnoreJid: jid => jid === 'status@broadcast' || jid?.endsWith('@newsletter'),
      cachedGroupMetadata: async jid => serializer.getCachedGroup(jid),
      getMessage: async key => this.#msgStore.get(`${key.remoteJid}:${key.id}`),
    });

    this.#sock = sock;
    let pairingRequested = false;
    let codeSent = false;

    if (!isRegistered && callbacks.onCode) {
      this.#codeTimer = setTimeout(async () => {
        if (!codeSent && !this.connected) {
          await callbacks.onError?.(new Error('Tiempo agotado al generar el código.'));
          await this.manager.stop(this.id, { deleteSession: true });
        }
      }, CODE_TIMEOUT_MS);
    }

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
      if (sock !== this.#sock || this.#isClosing) return;

      if (qr && !isRegistered && !pairingRequested && callbacks.onCode) {
        pairingRequested = true;
        try {
          const code = await sock.requestPairingCode(this.id);
          codeSent = true;
          clearTimeout(this.#codeTimer);
          this.#codeTimer = null;
          this.#linkTimer = setTimeout(async () => {
            if (!this.connected) {
              await this.manager.stop(this.id, { deleteSession: true });
            }
          }, LINK_TIMEOUT_MS);
          await callbacks.onCode(code);
        } catch (err) {
          clearTimeout(this.#codeTimer);
          await callbacks.onError?.(err);
          await this.manager.stop(this.id, { deleteSession: true });
        }
      }

      if (connection === 'open') {
        this.#clearTimers();
        this.#retryCount = 0;
        this.connected = true;
        if (!this.#stats.startedAt) this.#stats.startedAt = Date.now();
        console.log(`[SubBot:${this.id}] Conectado ✔️`);
        await callbacks.onOpen?.(this);
        callbacks = {};
      }

      if (connection === 'close') {
        this.connected = false;
        const code = lastDisconnect?.error?.output?.statusCode;

        if (code === DisconnectReason.restartRequired) {
          await flushCreds();
          this.#scheduleReconnect(1500, callbacks);
          return;
        }

        if (
          code === DisconnectReason.loggedOut ||
          code === DisconnectReason.forbidden ||
          code === DisconnectReason.connectionReplaced
        ) {
          console.warn(`[SubBot:${this.id}] Sesión cerrada (${code}). Limpiando...`);
          await callbacks.onClose?.(code);
          await this.manager.stop(this.id, { deleteSession: code !== DisconnectReason.connectionReplaced });
          return;
        }

        if (!isRegistered && !this.#stats.startedAt) {
          await callbacks.onError?.(new Error(`Conexión cerrada antes de vincular (${code || 'desconocido'}).`));
          await this.manager.stop(this.id, { deleteSession: true });
          return;
        }

        if (this.#retryCount >= MAX_RETRIES) {
          console.warn(`[SubBot:${this.id}] Máximo de reintentos alcanzado. Eliminando sesión.`);
          await this.manager.stop(this.id, { deleteSession: true });
          return;
        }

        this.#retryCount++;
        this.#scheduleReconnect(Math.min(2000 * 2 ** this.#retryCount, 30000), {});
      }
    });

    sock.ev.on('messages.upsert', ({ messages, type }) => {
      if (!this.connected || type !== 'notify') return;
      for (const msg of messages) {
        const jid = msg.key?.remoteJid;
        if (!msg.message || !jid || jid === 'status@broadcast' || jid.endsWith('@newsletter')) continue;
        this.#remember(msg.key, msg.message);
        if (this.#sentIds.has(msg.key.id)) continue;
        if (this.selfMode && !msg.key.fromMe) continue;
        this.#stats.messagesIn++;
        void this.manager.handleMessage(this, msg);
      }
    });

    sock.ev.on('group-participants.update', update => {
      if (!this.connected) return;
      serializer.invalidateGroup(update.id);
      void this.manager.handleParticipants(this, update);
    });

    sock.ev.on('groups.update', updates => {
      for (const u of updates) {
        if (u?.id) serializer.invalidateGroup(u.id);
      }
    });
  }

  #scheduleReconnect(waitMs, callbacks) {
    if (this.#isClosing) return;
    clearTimeout(this.#reconnectTimer);
    this.#stats.reconnects++;
    this.#reconnectTimer = setTimeout(() => {
      this.start(callbacks).catch(err => {
        console.error(`[SubBot:${this.id}] Error reconectando:`, err.message);
      });
    }, waitMs);
    this.#reconnectTimer.unref?.();
  }

  async close({ deleteSession = false } = {}) {
    if (this.#isClosing) return;
    this.#isClosing = true;
    this.#clearTimers();
    this.#destroySocket();
    this.#msgStore.clear();
    this.#sentIds.clear();
    if (deleteSession) {
      await rm(this.sessionDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

export class SubbotManager {
  #clients = new Map();
  #handler = null;
  #mainBot = null;
  #maxSubbots;

  constructor(opts = {}) {
    this.#maxSubbots = opts.maxSubbots ?? 50;
  }

  attach({ mainBot, handler }) {
    this.#mainBot = mainBot;
    this.#handler = handler;
    return this;
  }

  get mainBot() { return this.#mainBot; }
  get maxSubbots() { return this.#maxSubbots; }
  get count() { return this.#clients.size; }

  get(phone) {
    return this.#clients.get(onlyDigits(phone)) || null;
  }

  has(phone) {
    return this.#clients.has(onlyDigits(phone));
  }

  list() {
    return Array.from(this.#clients.values()).map(c => ({
      id: c.id,
      number: c.number,
      jid: c.jid,
      connected: c.connected,
      selfMode: c.selfMode,
      uptimeMs: c.stats.uptimeMs,
    }));
  }

  getMainNumber() {
    return onlyDigits(this.#mainBot?.sock?.user?.id?.split(':')[0]);
  }

  isBotConnected(num) {
    const clean = onlyDigits(num);
    if (!clean) return false;
    if (clean === this.getMainNumber() && Boolean(this.#mainBot?.sock?.user?.id)) return true;
    const sub = this.#clients.get(clean);
    if (sub?.connected) return true;
    for (const c of this.#clients.values()) {
      if (c.connected && c.number === clean) return true;
    }
    return false;
  }

  getGroupNumbers(m) {
    const set = new Set();
    if (!m?.isGroup) return set;
    for (const p of m.groupMetadata?.participants || []) {
      for (const raw of [p.id, p.phoneNumber, p.lid]) {
        const n = onlyDigits(String(raw || '').split(':')[0].split('@')[0]);
        if (n) set.add(n);
      }
    }
    return set;
  }

  resolveTargetNumber(m, raw = '') {
    const str = String(raw || '').trim();
    if (!str) return '';
    const digits = onlyDigits(str.split(':')[0].split('@')[0]);
    if (!digits) return '';
    if (m?.isGroup && m.groupMetadata?.participants?.length) {
      const part = m.groupMetadata.participants.find(p =>
        [p.id, p.phoneNumber, p.lid].some(v => onlyDigits(String(v || '').split(':')[0].split('@')[0]) === digits)
      );
      if (part) {
        for (const cand of [part.phoneNumber, part.id]) {
          if (cand && String(cand).endsWith('@s.whatsapp.net')) {
            const pn = onlyDigits(String(cand).split(':')[0].split('@')[0]);
            if (pn) return pn;
          }
        }
      }
    }
    return digits;
  }

  getActiveBots(m = null, showAll = false) {
    const groupNums = m?.isGroup && !showAll ? this.getGroupNumbers(m) : null;
    const result = [];
    const mainNum = this.getMainNumber();
    if (mainNum && Boolean(this.#mainBot?.sock?.user?.id) && (!groupNums || groupNums.has(mainNum))) {
      result.push({
        number: mainNum,
        jid: `${mainNum}@s.whatsapp.net`,
        isMain: true,
        selfMode: false,
        uptimeMs: this.#mainBot?.stats?.uptimeMs || 0,
      });
    }
    for (const s of this.list()) {
      if (!s.connected) continue;
      if (groupNums && !groupNums.has(s.number)) continue;
      result.push({
        number: s.number,
        jid: s.jid,
        isMain: false,
        selfMode: s.selfMode,
        uptimeMs: s.uptimeMs,
      });
    }
    return result;
  }

  async handleMessage(subbot, msg) {
    try {
      await this.#handler?.handleMessage?.(subbot, msg);
    } catch (err) {
      console.error(`[SubBot:${subbot.id} Handler Error]`, err);
    }
  }

  async handleParticipants(subbot, update) {
    try {
      await this.#handler?.handleParticipants?.(subbot, update);
    } catch (err) {
      console.error(`[SubBot:${subbot.id} GroupEvent Error]`, err);
    }
  }

  async spawn(phone, callbacks = {}) {
    const id = onlyDigits(phone);
    if (id.length < 8 || id.length > 15) throw new Error('Número inválido.');
    if (this.#clients.has(id)) throw new Error('Ya existe una sesión activa para ese número.');
    if (this.#clients.size >= this.#maxSubbots) {
      throw new Error(`Límite máximo de ${this.#maxSubbots} Sub-Bots alcanzado.`);
    }

    fs.mkdirSync(SUBS_DIR, { recursive: true });
    const sessionDir = path.join(SUBS_DIR, id);
    const client = new SubbotClient(this, id, sessionDir);
    this.#clients.set(id, client);

    try {
      await client.start(callbacks);
      return client;
    } catch (err) {
      this.#clients.delete(id);
      await client.close({ deleteSession: true });
      throw err;
    }
  }

  async stop(phone, { deleteSession = true } = {}) {
    const id = onlyDigits(phone);
    const client = this.#clients.get(id);
    if (client) {
      this.#clients.delete(id);
      await client.close({ deleteSession });
      return true;
    }
    if (deleteSession) {
      const dir = path.join(SUBS_DIR, id);
      if (fs.existsSync(dir)) {
        await rm(dir, { recursive: true, force: true }).catch(() => {});
        return true;
      }
    }
    return false;
  }

  async restoreAll() {
    if (!fs.existsSync(SUBS_DIR)) return;
    const entries = fs.readdirSync(SUBS_DIR, { withFileTypes: true })
      .filter(d => d.isDirectory() && fs.existsSync(path.join(SUBS_DIR, d.name, 'creds.json')))
      .map(d => onlyDigits(d.name))
      .filter(id => id.length >= 8 && id.length <= 15 && !this.#clients.has(id));

    if (!entries.length) return;
    console.log(`[SubBots] Restaurando ${entries.length} sesión(es) en segundo plano...`);

    for (const id of entries) {
      if (this.#clients.size >= this.#maxSubbots) break;
      const sessionDir = path.join(SUBS_DIR, id);
      const client = new SubbotClient(this, id, sessionDir);
      this.#clients.set(id, client);
      client.start().catch(err => {
        console.error(`[SubBot:${id}] Error al restaurar:`, err.message);
        this.#clients.delete(id);
      });
      await new Promise(r => setTimeout(r, 300));
    }
  }

  async closeAll() {
    const list = Array.from(this.#clients.values());
    this.#clients.clear();
    await Promise.allSettled(list.map(c => c.close({ deleteSession: false })));
  }
}

export default new SubbotManager();
