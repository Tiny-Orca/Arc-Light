import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
} from 'bugleys';
import pino from 'pino';
import readline from 'readline/promises';
import config from './config.js';
import db from './libreria/db.js';
import handler from './handler.js';

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class WhatsAppBot {
  #sock = null;
  #config;
  #db;
  #handler;
  #retryCount = 0;
  #isClosing = false;
  #pairingRequested = false;
  #stats = { startedAt: null, messagesIn: 0, messagesOut: 0, reconnects: 0 };

  constructor(opts = {}) {
    this.#config = opts.config || config;
    this.#db = opts.db || db;
    this.#handler = opts.handler || null;
  }

  async init() {
    this.#isClosing = false;
    this.#stats.startedAt = Date.now();
    if (this.#handler?.loadPlugins) await this.#handler.loadPlugins();
    await this.#connect();
    return this;
  }

  async #askPhoneNumber() {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
      const num = await rl.question(`☃️ Ingresa el número con código de país (ej. 50499999999): `);
      return num.replace(/[^0-9]/g, '');
    } finally {
      rl.close();
    }
  }

  async #connect() {
    const { state, saveCreds } = this.#db.getAuthState();
    const { version } = await fetchLatestBaileysVersion();
    this.#sock = makeWASocket({
      version,
      auth: state,
      logger: pino({ level: 'silent' }),
      markOnlineOnConnect: this.#config.connection.markOnlineOnConnect,
      syncFullHistory: false,
    });
    this.#registerEvents(saveCreds);
    if (!this.#sock.authState.creds.registered && !this.#pairingRequested) {
      this.#pairingRequested = true;
      const phone = (this.#config.phoneNumber || await this.#askPhoneNumber()).replace(/[^0-9]/g, '');
      await delay(2000);
      const code = await this.#sock.requestPairingCode(phone);
      const formatted = code?.match(/.{1,4}/g)?.join('-') || code;
      console.log(`🍙 ${formatted}`);
    }
  }

  #registerEvents(saveCreds) {
    this.#sock.ev.on('creds.update', saveCreds);
    this.#sock.ev.on('connection.update', async ({ connection, lastDisconnect }) => {
      if (connection === 'open') {
        this.#retryCount = 0;
        this.#pairingRequested = false;
        console.log(`[${this.#config.botName}] Conectado ✔️`);
      }
      if (connection === 'close') await this.#handleDisconnect(lastDisconnect);
    });
    this.#sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return;
      for (const rawMsg of messages) {
        if (!rawMsg.message || rawMsg.key.fromMe) continue;
        this.#stats.messagesIn++;
        if (this.#handler?.handleMessage) {
          try {
            await this.#handler.handleMessage(this, rawMsg);
          } catch (err) {
            console.error(`[Handler Error] ${err.message}`);
          }
        }
      }
    });
    this.#sock.ev.on('group-participants.update', async (update) => {
      if (this.#handler?.handleParticipants) {
        try {
          await this.#handler.handleParticipants(this, update);
        } catch (err) {
          console.error(`[GroupEvent Error] ${err.message}`);
        }
      }
    });
  }

  async #handleDisconnect(lastDisconnect) {
    if (this.#isClosing) return;
    const code = lastDisconnect?.error?.output?.statusCode;
    if (code === DisconnectReason.loggedOut) {
      console.error(`La sesión fue cerrada. Limpiando credenciales...`);
      this.#db.clearAuth();
      this.#pairingRequested = false;
      return;
    }
    if (this.#retryCount >= this.#config.connection.maxRetries) {
      console.error(`Se alcanzo el límite máximo de reconexiones.`);
      return;
    }
    this.#retryCount++;
    this.#stats.reconnects++;
    const waitMs = Math.min(1000 * 2 ** this.#retryCount, 30000);
    console.warn(`🧁 Reconectando en ${waitMs}ms ( Intento ${this.#retryCount} )...`);
    await delay(waitMs);
    await this.#connect();
  }

  async send(jid, content, options = {}) {
    if (!this.#sock) throw new Error('Socket no inicializado');
    const res = await this.#sock.sendMessage(jid, content, options);
    this.#stats.messagesOut++;
    return res;
  }

  async close() {
    this.#isClosing = true;
    try { this.#sock?.end(undefined); } catch {}
    this.#sock = null;
    this.#db.close();
  }

  get sock() { return this.#sock; }
  get db() { return this.#db; }
  get stats() {
    return {
      ...this.#stats,
      uptimeMs: this.#stats.startedAt ? Date.now() - this.#stats.startedAt : 0,
    };
  }
}

const bot = new WhatsAppBot({ config, db, handler });
await bot.init();

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    console.log(`\nCerrando conexión ( ${signal} )...`);
    await bot.close();
    process.exit(0);
  });
}

export default bot;