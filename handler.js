import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import './config.js';
import db from './libreria/db.js';
import serializer from './libreria/utils2.js';
import utils from './libreria/utils.js';
import { resolvePersonality } from './libreria/personalidades.js';
import { logCommand } from './libreria/console.js';

export class CommandHandler {
  #commands = new Map();
  #aliases = new Map();
  #hooks = [];
  #cooldowns = new Map();
  #seenMsgs = new Map();
  #seenEvents = new Map();
  #commandsDir;

  constructor(opts = {}) {
    this.#commandsDir = opts.commandsDir || globalThis.commandsDir;
  }

  #scanFiles(dir) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const files = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) files.push(...this.#scanFiles(fullPath));
      else if (entry.isFile() && entry.name.endsWith('.js')) files.push(fullPath);
    }
    return files;
  }

  async loadPlugins(dir = this.#commandsDir) {
    await import(`./config.js?t=${Date.now()}`);
    this.#commands.clear();
    this.#aliases.clear();
    this.#hooks = [];
    const resolvedDir = path.resolve(dir);
    for (const file of this.#scanFiles(resolvedDir)) {
      const mod = await import(`${pathToFileURL(file).href}?t=${Date.now()}`);
      const plugin = mod.default || mod;
      if (!plugin) continue;
      if (path.basename(file).startsWith('_') || typeof plugin.before === 'function') {
        this.#hooks.push(plugin);
      }
      if (plugin.name && typeof plugin.execute === 'function') {
        const relFolder = path.relative(resolvedDir, path.dirname(file));
        const category = plugin.category || relFolder || 'general';
        const name = plugin.name.toLowerCase();
        this.#commands.set(name, { ...plugin, name, category });
        if (Array.isArray(plugin.aliases)) {
          for (const alias of plugin.aliases) this.#aliases.set(alias.toLowerCase(), name);
        }
      }
    }
    console.log(`[ Handler ] ${this.#commands.size} comandos y ${this.#hooks.length} hooks cargados`);
    return this;
  }

  #matchPrefix(body) {
    return globalThis.prefixes.find(p => body.startsWith(p)) || null;
  }

  #checkCooldown(sender, cmdName, cooldownMs) {
    if (!cooldownMs) return 0;
    const key = `${sender}:${cmdName}`;
    const now = Date.now();
    const expiresAt = this.#cooldowns.get(key) || 0;
    if (now < expiresAt) return expiresAt - now;
    this.#cooldowns.set(key, now + cooldownMs);
    if (this.#cooldowns.size > 2000) {
      for (const [k, exp] of this.#cooldowns) {
        if (now >= exp) this.#cooldowns.delete(k);
      }
    }
    return 0;
  }

  #quickCommandText(message) {
    let cur = message;
    for (let i = 0; i < 4 && cur && typeof cur === 'object'; i++) {
      if (cur.ephemeralMessage?.message) cur = cur.ephemeralMessage.message;
      else if (cur.viewOnceMessage?.message) cur = cur.viewOnceMessage.message;
      else if (cur.viewOnceMessageV2?.message) cur = cur.viewOnceMessageV2.message;
      else if (cur.documentWithCaptionMessage?.message) cur = cur.documentWithCaptionMessage.message;
      else break;
    }
    if (!cur || typeof cur !== 'object') return '';
    return (
      cur.conversation ||
      cur.extendedTextMessage?.text ||
      cur.imageMessage?.caption ||
      cur.videoMessage?.caption ||
      ''
    ).trim();
  }

  #parseQuickCmd(text) {
    if (!text) return null;
    const prefix = this.#matchPrefix(text);
    if (!prefix) return null;
    const args = text.slice(prefix.length).trim().split(/\s+/);
    const invoked = args.shift()?.toLowerCase();
    if (!invoked) return null;
    const cmdName = this.#aliases.get(invoked) || invoked;
    if (!this.#commands.has(cmdName)) return null;
    return { cmdName, invoked, args };
  }

  #isCommandText(text) {
    return Boolean(this.#parseQuickCmd(text));
  }

  #claimKey(map, key, ttlMs, maxSize) {
    const now = Date.now();
    const exp = map.get(key);
    if (exp && now < exp) return false;
    map.set(key, now + ttlMs);
    if (map.size > maxSize) {
      for (const [k, t] of map) {
        if (now >= t || map.size > maxSize) map.delete(k);
        if (map.size <= maxSize) break;
      }
    }
    return true;
  }

  async handleMessage(bot, rawMsg) {
    const chatId = rawMsg.key?.remoteJid;
    const msgId = rawMsg.key?.id;
    const isGroupChat = Boolean(chatId?.endsWith('@g.us'));
    const quickText = this.#quickCommandText(rawMsg.message);
    const quick = this.#parseQuickCmd(quickText);
    const botNum = bot.number || '';
    const subManager = bot.subbots || globalThis.subbots;
    const fromMe = Boolean(rawMsg.key?.fromMe);

    if (quick?.cmdName === 'self' && !bot.isSubbot && isGroupChat) {
      const pNum = String(rawMsg.key?.participantAlt || rawMsg.key?.participant || '').split(':')[0].split('@')[0].replace(/\D/g, '');
      if (pNum && subManager?.has(pNum)) return;
    }

    if (isGroupChat) {
      const grp = db.getGroup(chatId);
      const isGroupOff = Boolean(grp?.botDisabled);
      const isSelfOff = Boolean(botNum && Array.isArray(grp?.disabledBots) && grp.disabledBots.includes(botNum));
      const isLegacySubOff = Boolean(bot.isSubbot && grp?.subbotDisabled);

      if (isGroupOff || isSelfOff || isLegacySubOff) {
        const isBotOn = quick?.cmdName === 'bot' && (quick.invoked === 'boton' || quick.args[0]?.toLowerCase() === 'on');
        if (!isBotOn) return;
      }

      if (grp?.primaryBot && grp.primaryBot !== botNum) {
        const isDelPrimary = quick?.cmdName === 'delprimary';
        const isSetPrimaryOffline = quick?.cmdName === 'setprimary' && !subManager?.isBotConnected(grp.primaryBot);
        const isSubSelfControl = bot.isSubbot && fromMe && (quick?.cmdName === 'self' || quick?.cmdName === 'bot');
        if (!isDelPrimary && !isSetPrimaryOffline && !isSubSelfControl) return;
      }
    }

    const isOwnSubControl = isGroupChat && bot.isSubbot && fromMe && (quick?.cmdName === 'self' || quick?.cmdName === 'bot');
    const dedupKey = isOwnSubControl ? `${chatId}:${msgId}:${botNum}` : `${chatId}:${msgId}`;
    if (isGroupChat && msgId && !this.#claimKey(this.#seenMsgs, dedupKey, 15_000, 500)) {
      return;
    }

    const antiPrivateOn = !isGroupChat && Boolean(db.getBotSettings()?.antiprivado);
    let alreadyRead = false;
    if (quick && !antiPrivateOn) {
      alreadyRead = true;
      bot.sock?.readMessages([rawMsg.key]).catch(() => {});
    }
    const m = await serializer.serialize(bot, rawMsg);
    if (!m) return;
    if (!m.isGroup && db.getBotSettings()?.antiprivado && !m.isOwner && !m.isSubbotOwner) {
      return;
    }
    const group = m.isGroup ? db.getGroup(m.chat) : null;
    for (const hook of this.#hooks) {
      const fn = hook.before || hook.execute;
      if (typeof fn !== 'function') continue;
      const stop = await fn(m, { bot, db, utils, group });
      if (stop === true) return;
    }
    const prefix = this.#matchPrefix(m.body);
    if (!prefix) return;
    const args = m.body.slice(prefix.length).trim().split(/\s+/);
    const invoked = args.shift()?.toLowerCase();
    if (!invoked) return;
    const cmdName = this.#aliases.get(invoked) || invoked;
    const cmd = this.#commands.get(cmdName);
    if (!cmd) return;
    const user = db.getUser(m.sender);
    if (!m.isOwner && (user.banned || group?.banned)) return;
    if (!alreadyRead) m.read().catch(() => {});
    const personality = resolvePersonality(group?.personality, cmd.name);
    const react = m.react;
    m.react = emoji => react(personality.emoji(emoji));
    const marker = personality.emoji('🌳');
    if (cmd.owner && !m.isOwner) return m.reply(`> ${marker} El comando está reservado para el dueño.`);
    if (cmd.group && !m.isGroup) return m.reply(`> ${marker} Este comando solo funciona en grupos.`);
    if (cmd.private && m.isGroup) return m.reply(`> ${marker} Este comando actualmente no funciona en grupos.`);
    if (cmd.admin && !m.isAdmin) return m.reply(`> ${marker} Necesitas ser administrador para ejecutar esta solicitud.`);
    if (cmd.botAdmin && !m.isBotAdmin) return m.reply(`> ${marker} El bot necesita ser administrador.`);
    if (!m.isOwner && this.#checkCooldown(m.sender, cmd.name, cmd.cooldown ?? 0) > 0) return;
    db.recordCommand(m.sender);
    const startedAt = Date.now();
    let execError = null;
    try {
      await cmd.execute(m, {
        bot,
        args,
        text: args.join(' '),
        prefix,
        command: cmd.name,
        db,
        utils,
        handler: this,
        personality,
        subbots: bot.subbots || globalThis.subbots,
      });
    } catch (err) {
      execError = err;
      throw err;
    } finally {
      logCommand(m, {
        bot,
        prefix,
        invoked,
        command: cmd.name,
        args,
        durationMs: Date.now() - startedAt,
        error: execError,
      });
    }
  }

  async handleParticipants(bot, update) {
    serializer.invalidateGroup(update.id);
    const group = db.getGroup(update.id);
    const botNum = bot.number || '';
    if (group?.botDisabled) return;
    if (botNum && Array.isArray(group?.disabledBots) && group.disabledBots.includes(botNum)) return;
    if (bot.isSubbot && group?.subbotDisabled) return;
    if (group?.primaryBot && group.primaryBot !== botNum) return;
    const pIds = (update.participants || [])
      .map(p => (typeof p === 'string' ? p : (p?.id || p?.phoneNumber || p?.lid || '')))
      .filter(Boolean)
      .sort()
      .join(',');
    const evKey = `${update.id}:${update.action}:${pIds}`;
    if (!this.#claimKey(this.#seenEvents, evKey, 10_000, 200)) return;
    const personality = resolvePersonality(group?.personality, 'welcome');
    for (const hook of this.#hooks) {
      if (typeof hook.onParticipants !== 'function') continue;
      await hook.onParticipants(bot, update, { db, utils, personality });
    }
  }

  get commands() {
    return Array.from(this.#commands.values());
  }

  get categories() {
    const grouped = new Map();
    for (const cmd of this.#commands.values()) {
      if (cmd.hidden) continue;
      if (!grouped.has(cmd.category)) grouped.set(cmd.category, []);
      grouped.get(cmd.category).push(cmd);
    }
    return grouped;
  }
}

export default new CommandHandler();
