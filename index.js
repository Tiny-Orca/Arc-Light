import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestWaWebVersion,
  makeCacheableSignalKeyStore,
  useMultiFileAuthState,
} from 'bugleys';
import pino from 'pino';
import readline from 'readline/promises';
import { rm } from 'fs/promises';
import config from './config.js';
import db from './libreria/db.js';
import handler from './handler.js';

const SESSION_DIR = './Sessions/Owner';
const MSG_LIMIT = 500;
const logger = pino({ level: 'silent' });
const onlyDigits = (value) => String(value ?? '').replace(/\D/g, '');

export class WhatsAppBot {
  #sock = null;
  #config;
  #db;
  #handler;
  #auth = null;
  #phone = '';
  #retryCount = 0;
  #reconnectTimer = null;
  #isClosing = false;
  #msgStore = new Map();
  #stats = { startedAt: null, messagesIn: 0, messagesOut: 0, reconnects: 0 };

  constructor(opts = {}) {
    this.#config = opts.config || config;
    this.#db = opts.db || db;
    this.#handler = opts.handler || null;
  }

  async init() {
    this.#isClosing = false;
    this.#stats.startedAt = Date.now();
    await this.#handler?.loadPlugins?.();
    await this.#loadAuth();

    // Restos de una vinculación incompleta: empezar limpio
    const { creds } = this.#auth.state;
    if (!creds.registered && !creds.account) await this.#resetAuth();

    // El número se pide ANTES de abrir el socket, para que no caduque mientras escribes
    if (!this.#isLinked()) await this.#ensurePhone();

    await this.#connect();
    return this;
  }

  #isLinked() {
    const { creds } = this.#auth.state;
    return Boolean(creds.registered || creds.account);
  }

  async #loadAuth() {
    this.#auth = await useMultiFileAuthState(SESSION_DIR);
  }

  async #resetAuth() {
    await rm(SESSION_DIR, { recursive: true, force: true });
    await this.#loadAuth();
  }

  async #ensurePhone() {
    this.#phone = onlyDigits(this.#config.phoneNumber);
    if (this.#phone) return;

    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
      while (this.#phone.length < 8) {
        this.#phone = onlyDigits(await rl.question('☃️ Número con código de país (ej. 51999999999): '));
      }
    } finally {
      rl.close();
    }
  }

  async #getVersion() {
    try {
      const { version, isLatest } = await fetchLatestWaWebVersion();
      if (!isLatest) console.warn('No se pudo obtener la versión actual de WhatsApp Web.');
      return version;
    } catch (err) {
      console.warn(`Error obteniendo la versión: ${err.message}`);
      return undefined;
    }
  }

  async #connect() {
    if (this.#isClosing) return;
    this.#destroySocket();

    const version = await this.#getVersion();
    if (this.#isClosing) return;
    const { state, saveCreds } = this.#auth;

    const sock = makeWASocket({
      ...(version && { version }),
      logger,
      browser: Browsers.macOS('Chrome'),
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, logger),
      },
      markOnlineOnConnect: this.#config.connection?.markOnlineOnConnect ?? false,
      syncFullHistory: false,
      getMessage: async (key) => this.#msgStore.get(`${key.remoteJid}:${key.id}`),
    });

    this.#sock = sock;
    this.#registerEvents(sock, saveCreds);
  }

  #registerEvents(sock, saveCreds) {
    let pairingRequested = false; // uno por socket

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
      if (sock !== this.#sock) return;
      try {
        // El evento "qr" indica que el socket ya está listo para pedir el código
        if (qr && !this.#isLinked() && !pairingRequested) {
          pairingRequested = true;
          const code = await sock.requestPairingCode(this.#phone);
          console.log(`🍙 Código: ${code.match(/.{1,4}/g)?.join('-') ?? code}`);
        }
        if (connection === 'open') {
          this.#retryCount = 0;
          console.log(`[${this.#config.botName}] Conectado ✔️`);
        }
        if (connection === 'close') await this.#handleDisconnect(lastDisconnect);
      } catch (err) {
        console.error(`[Conexión] ${err.message}`);
        if (sock === this.#sock) sock.end(err);
      }
    });

    sock.ev.on('messages.upsert', ({ messages, type }) => {
      for (const msg of messages) {
        if (!msg.message) continue;
        this.#remember(msg.key, msg.message);
        if (type !== 'notify' || msg.key.fromMe || msg.key.remoteJid === 'status@broadcast') continue;
        this.#stats.messagesIn++;
        // Sin await: un comando lento no bloquea a los demás
        void this.#safeRun('Handler', () => this.#handler?.handleMessage?.(this, msg));
      }
    });

    sock.ev.on('group-participants.update', (update) => {
      void this.#safeRun('GroupEvent', () => this.#handler?.handleParticipants?.(this, update));
    });
  }

  async #safeRun(label, task) {
    try {
      await task();
    } catch (err) {
      console.error(`[${label} Error]`, err);
    }
  }

  #remember(key, message) {
    this.#msgStore.set(`${key.remoteJid}:${key.id}`, message);
    if (this.#msgStore.size > MSG_LIMIT) {
      this.#msgStore.delete(this.#msgStore.keys().next().value);
    }
  }

  async #handleDisconnect(lastDisconnect) {
    if (this.#isClosing) return;
    const code = lastDisconnect?.error?.output?.statusCode;
    console.warn(`[Socket] Desconectado (${code}): ${lastDisconnect?.error?.message}`);

    // Normal justo después de vincular: reconectar sin gastar intentos
    if (code === DisconnectReason.restartRequired) return this.#schedule(1000);

    if (code === DisconnectReason.connectionReplaced || code === DisconnectReason.forbidden) {
      console.error('Sesión reemplazada o acceso rechazado. No se reintentará.');
      return this.#destroySocket();
    }

    if (this.#retryCount >= (this.#config.connection?.maxRetries ?? 10)) {
      console.error('Se alcanzó el límite de reconexiones.');
      return this.#destroySocket();
    }
    this.#retryCount++;

    if (code === DisconnectReason.loggedOut) {
      console.warn('Sesión cerrada. Limpiando credenciales...');
      this.#destroySocket();
      await this.#resetAuth();
      await this.#ensurePhone();
    }

    this.#schedule(Math.min(1000 * 2 ** this.#retryCount, 30000));
  }

  #schedule(waitMs) {
    if (this.#isClosing) return;
    clearTimeout(this.#reconnectTimer);
    this.#stats.reconnects++;
    console.warn(`🧁 Reconectando en ${waitMs}ms (intento ${this.#retryCount})...`);
    this.#reconnectTimer = setTimeout(() => {
      this.#connect().catch((err) => {
        console.error(`[Reconexión] ${err.message}`);
        if (this.#retryCount++ < (this.#config.connection?.maxRetries ?? 10)) this.#schedule(10000);
      });
    }, waitMs);
  }

  #destroySocket() {
    const old = this.#sock;
    if (!old) return;
    this.#sock = null; // los eventos del socket viejo quedan ignorados
    try {
      old.end(undefined);
    } catch {}
  }

  async send(jid, content, options = {}) {
    if (!this.#sock) throw new Error('Socket no inicializado');
    const res = await this.#sock.sendMessage(jid, content, options);
    if (res?.message) this.#remember(res.key, res.message);
    this.#stats.messagesOut++;
    return res;
  }

  async close() {
    if (this.#isClosing) return;
    this.#isClosing = true;
    clearTimeout(this.#reconnectTimer);
    this.#destroySocket();
    this.#db.close?.();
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

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => {
    console.log(`\nCerrando conexión (${signal})...`);
    await bot.close();
    process.exit(0);
  });
}

await bot.init();

export default bot;
