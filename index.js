import makeWASocket, * as baileys from 'bugleys';
import pino from 'pino';
import readline from 'node:readline/promises';
import config from './config.js';
import db from './libreria/db.js';
import handler from './handler.js';

const { DisconnectReason, fetchLatestBaileysVersion, Browsers } = baileys;
const logger = pino({ level: process.env.BOT_LOG_LEVEL || 'warn' });
const normalizePhone = (value) => String(value ?? '').replace(/\D/g, '');
const validPhone = (value) => /^[1-9]\d{6,14}$/.test(value);
const reasonOf = (error) => error?.output?.statusCode ?? error?.statusCode ?? error?.data?.statusCode;

export class WhatsAppBot {
  #sock = null;
  #config;
  #db;
  #handler;
  #session = null;
  #phone = '';
  #input = null;
  #retryCount = 0;
  #retryTimer = null;
  #connecting = null;
  #initializing = null;
  #closing = null;
  #isClosing = false;
  #ready = false;
  #version = null;
  #versionExpires = 0;
  #writes = Promise.resolve();
  #stats = { startedAt: null, messagesIn: 0, messagesOut: 0, reconnects: 0 };

  constructor(opts = {}) {
    this.#config = opts.config || config;
    this.#db = opts.db || db;
    this.#handler = opts.handler ?? null;
  }

  init() {
    if (this.#initializing) return this.#initializing;
    if (this.#isClosing) return Promise.reject(new Error('Bot cerrado'));
    this.#initializing = this.#initialize().then(() => this);
    return this.#initializing;
  }

  async #initialize() {
    this.#stats.startedAt = Date.now();
    await this.#handler?.loadPlugins?.();
    if (this.#isClosing) return;
    const auth = await this.#db.getAuthState();
    if (!auth.state.creds.registered) await this.#preparePhone();
    if (!this.#isClosing) await this.#connect(auth);
  }

  async #preparePhone() {
    if (validPhone(this.#phone)) return;
    const configured = normalizePhone(this.#config.phoneNumber);
    if (configured) {
      if (!validPhone(configured)) throw new Error('phoneNumber inválido en config.js');
      this.#phone = configured;
      return;
    }
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    this.#input = rl;
    try {
      while (!this.#isClosing) {
        const phone = normalizePhone(await rl.question('Ingresa el número con código de país: '));
        if (validPhone(phone)) {
          this.#phone = phone;
          return;
        }
        console.warn('[Auth] Número inválido. Incluye el código de país.');
      }
    } finally {
      rl.close();
      this.#input = null;
    }
  }

  async #getVersion() {
    if (this.#version && Date.now() < this.#versionExpires) return this.#version;
    try {
      const { version, error } = await fetchLatestBaileysVersion();
      if (error) throw error;
      if (!Array.isArray(version) || version.length !== 3 || !version.every(Number.isInteger)) {
        throw new Error('Versión de protocolo inválida');
      }
      this.#version = version;
      this.#versionExpires = Date.now() + 3600000;
    } catch (err) {
      console.warn(`[Version] ${err.message}; usando ${this.#version ? 'la última versión conocida' : 'la versión predeterminada de bugleys'}.`);
    }
    return this.#version;
  }

  #connect(auth) {
    if (this.#isClosing || this.#session) return Promise.resolve();
    if (this.#connecting) return this.#connecting;
    this.#connecting = this.#createSocket(auth).finally(() => {
      this.#connecting = null;
    });
    return this.#connecting;
  }

  async #createSocket(auth) {
    await this.#writes;
    if (this.#isClosing) return;
    auth ??= await this.#db.getAuthState();
    if (!auth.state.creds.registered) await this.#preparePhone();
    const version = await this.#getVersion();
    if (this.#isClosing || this.#session) return;
    const connection = this.#config.connection ?? {};
    const sock = makeWASocket({
      ...(version ? { version } : {}),
      ...(typeof Browsers?.macOS === 'function' ? { browser: Browsers.macOS('Chrome') } : {}),
      auth: auth.state,
      logger,
      markOnlineOnConnect: connection.markOnlineOnConnect ?? false,
      syncFullHistory: false,
      keepAliveIntervalMs: 30000,
      connectTimeoutMs: 30000
    });
    const session = { sock, auth, listeners: [], pairing: false, closed: false };
    this.#session = session;
    this.#sock = sock;
    this.#ready = false;
    try {
      this.#registerEvents(session);
    } catch (err) {
      this.#dispose(session);
      throw err;
    }
  }

  #active(session) {
    return !this.#isClosing && !session.closed && this.#session === session;
  }

  #listen(session, event, callback) {
    const listener = (...args) => {
      if (!this.#active(session)) return;
      try {
        Promise.resolve(callback(...args)).catch((err) => {
          console.error(`[${event}] ${err?.message ?? err}`);
        });
      } catch (err) {
        console.error(`[${event}] ${err?.message ?? err}`);
      }
    };
    session.sock.ev.on(event, listener);
    session.listeners.push([event, listener]);
  }

  #registerEvents(session) {
    this.#listen(session, 'creds.update', (update) => {
      if (update && typeof update === 'object') Object.assign(session.auth.state.creds, update);
      this.#writes = this.#writes.then(() => session.auth.saveCreds(update)).catch((err) => {
        console.error(`[Auth] No se pudieron guardar las credenciales: ${err.message}`);
      });
      return this.#writes;
    });

    this.#listen(session, 'connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;
      if (connection === 'close') {
        this.#disconnect(session, lastDisconnect?.error);
        return;
      }
      if (connection === 'open') {
        this.#retryCount = 0;
        this.#ready = true;
        console.log(`[${this.#config.botName || 'Bot'}] Conectado`);
        return;
      }
      if (qr && !session.auth.state.creds.registered && !session.pairing) {
        await this.#requestPairing(session);
      }
    });

    this.#listen(session, 'messages.upsert', async ({ messages, type }) => {
      if (!this.#ready || type !== 'notify') return;
      for (const rawMsg of messages ?? []) {
        if (!this.#active(session) || !this.#ready) break;
        if (!rawMsg?.message || rawMsg.key?.fromMe || rawMsg.key?.remoteJid === 'status@broadcast') continue;
        this.#stats.messagesIn++;
        try {
          await this.#handler?.handleMessage?.(this, rawMsg);
        } catch (err) {
          console.error(`[Handler] ${err?.message ?? err}`);
        }
      }
    });

    this.#listen(session, 'group-participants.update', async (update) => {
      if (this.#ready) await this.#handler?.handleParticipants?.(this, update);
    });
  }

  async #requestPairing(session) {
    if (!this.#active(session) || session.pairing || session.auth.state.creds.registered) return;
    session.pairing = true;
    try {
      const code = await session.sock.requestPairingCode(this.#phone);
      if (!this.#active(session)) return;
      if (typeof code !== 'string' || !code.length) throw new Error('Código de vinculación vacío');
      console.log(`[Auth] Código de vinculación: ${code.match(/.{1,4}/g).join('-')}`);
      console.log('[Auth] Introduce el código en Dispositivos vinculados de WhatsApp.');
    } catch (err) {
      if (!this.#active(session)) return;
      console.error(`[Auth] Error de vinculación: ${err?.message ?? err}`);
      this.#disconnect(session, err);
    }
  }

  #dispose(session) {
    if (session.closed) return;
    session.closed = true;
    if (this.#session === session) {
      this.#session = null;
      this.#sock = null;
      this.#ready = false;
    }
    for (const [event, listener] of session.listeners) {
      try {
        if (typeof session.sock.ev.off === 'function') session.sock.ev.off(event, listener);
        else session.sock.ev.removeListener?.(event, listener);
      } catch (err) {
        console.warn(`[Socket] ${err.message}`);
      }
    }
    session.listeners.length = 0;
    try {
      session.sock.end(undefined);
    } catch (err) {
      console.warn(`[Socket] ${err.message}`);
    }
  }

  #disconnect(session, error) {
    if (!this.#active(session)) return;
    const reason = Number(reasonOf(error)) || 0;
    console.warn(`[Socket] Desconectado (${reason || 'sin código'}): ${error?.message || 'Sin detalle'}`);
    this.#dispose(session);
    this.#scheduleReconnect(reason);
  }

  #scheduleReconnect(reason = 0) {
    if (this.#isClosing || this.#retryTimer || this.#session) return;
    const terminal = new Map([
      [DisconnectReason.loggedOut ?? 401, 'Sesión desvinculada. Restablece la sesión para volver a vincular.'],
      [DisconnectReason.connectionReplaced ?? 440, 'Conexión reemplazada por otra instancia.'],
      [DisconnectReason.forbidden ?? 403, 'Conexión rechazada por WhatsApp.'],
      [DisconnectReason.multideviceMismatch ?? 411, 'Sesión multidispositivo incompatible.'],
      [DisconnectReason.badSession ?? 500, 'Sesión inválida. Revisa las credenciales antes de restablecerla.']
    ]);
    if (terminal.has(reason)) {
      console.error(`[Socket] ${terminal.get(reason)} No se eliminarán credenciales automáticamente.`);
      return;
    }
    const configured = Number(this.#config.connection?.maxRetries ?? 10);
    const limit = Number.isSafeInteger(configured) && configured >= 0 ? configured : 10;
    if (this.#retryCount >= limit) {
      console.error('[Socket] Límite de reconexiones alcanzado. Credenciales conservadas.');
      return;
    }
    const attempt = ++this.#retryCount;
    const waitMs = reason === (DisconnectReason.restartRequired ?? 515)
      ? 1000
      : Math.min(1000 * 2 ** Math.min(attempt, 10), 30000);
    console.warn(`[Socket] Reconexión en ${waitMs} ms (${attempt}/${limit})`);
    this.#retryTimer = setTimeout(() => {
      this.#retryTimer = null;
      this.#stats.reconnects++;
      void this.#connect().catch((err) => {
        console.error(`[Socket] Error al reconectar: ${err?.message ?? err}`);
        this.#scheduleReconnect(Number(reasonOf(err)) || 0);
      });
    }, waitMs);
  }

  async send(jid, content, options = {}) {
    const session = this.#session;
    if (!session || !this.#active(session) || !this.#ready) {
      throw new Error('WhatsApp no está conectado');
    }
    const result = await session.sock.sendMessage(jid, content, options);
    this.#stats.messagesOut++;
    return result;
  }

  close() {
    if (this.#closing) return this.#closing;
    this.#isClosing = true;
    this.#ready = false;
    clearTimeout(this.#retryTimer);
    this.#retryTimer = null;
    this.#input?.close();
    if (this.#session) this.#dispose(this.#session);
    this.#closing = (async () => {
      await this.#initializing?.catch(() => {});
      await this.#connecting?.catch(() => {});
      await this.#writes;
      await this.#db.close();
    })();
    return this.#closing;
  }

  get sock() { return this.#sock; }
  get db() { return this.#db; }
  get ready() { return this.#ready; }
  get stats() {
    return {
      ...this.#stats,
      uptimeMs: this.#stats.startedAt ? Date.now() - this.#stats.startedAt : 0
    };
  }
}

const bot = new WhatsAppBot({ config, db, handler });

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    console.log(`[Bot] Cerrando conexión (${signal})`);
    void bot.close().then(() => process.exit(0)).catch((err) => {
      console.error(`[Bot] ${err?.message ?? err}`);
      process.exit(1);
    });
  });
}

try {
  await bot.init();
} catch (err) {
  console.error(`[Bot] Error de inicio: ${err?.message ?? err}`);
  await bot.close().catch((closeError) => console.error(`[Bot] ${closeError.message}`));
  process.exitCode = 1;
}

export default bot;
