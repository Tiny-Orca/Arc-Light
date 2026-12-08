import { resolvePersonality } from '../libreria/personalidades.js';

export default {
  async before(m, { bot, db, group }) {
    if (!m.isGroup || m.key?.fromMe || m.fromMe) return;
    if (!m.isOwner && (db.getUser(m.sender)?.banned || group?.banned)) return;

    const normalize = jid =>
      String(jid || '')
        .replace(/:\d+(?=@)/g, '')
        .replace(/@c\.us$/, '@s.whatsapp.net');

    const number = String(bot.number || '').replace(/\D/g, '');

    const botIds = [
      bot.sock?.user?.id,
      bot.sock?.user?.lid,
      number ? `${number}@s.whatsapp.net` : null
    ].filter(Boolean).map(normalize);

    const mentions = [
      m.mentionedJid,
      m.mentionedJids,
      m.mentions,
      m.msg?.contextInfo?.mentionedJid,
      m.message?.extendedTextMessage?.contextInfo?.mentionedJid
    ].filter(Array.isArray).flat();

    const matched = mentions
      .map(normalize)
      .filter(jid => botIds.includes(jid));

    if (!matched.length) return;

    const body = String(m.body || '');

    if (globalThis.prefixes?.some(p => p && body.startsWith(p))) return;

    const personality = resolvePersonality(
      group?.personality,
      'chatgpt'
    );

    const prompt = body
      .replace(/@(\d+)/g, (mention, id) =>
        botIds.some(jid => jid.split('@')[0] === id)
          ? ''
          : mention
      )
      .replace(/[ \t]{2,}/g, ' ')
      .trim() || m.quoted?.body?.trim() || '';

    if (!prompt) {
      await m.reply(
        `> ${personality.emoji('🌳')} ¿En qué puedo ayudarte?`
      );
      return true;
    }

    await m.react(personality.emoji('🕓'));

    try {
      const res = await api('/chatgpt', { q: prompt });

      if (!res.ok) {
        throw new Error(`La API respondió ${res.status}`);
      }

      const data = await res.json();

      if (!data?.text?.trim()) {
        throw new Error('No se recibió respuesta de ChatGPT.');
      }

      await m.reply(data.text.trim());
      await m.react(personality.emoji('✅'));
    } catch (err) {
      await m.react(personality.emoji('❌'));
      await m.reply(`> Error: ${err.message}`);
    }

    return true;
  },
};
