import { inspect } from 'util';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import * as bugleys from 'bugleys';

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

export default {
  name: 'eval',
  aliases: ['exec', 'e', '>'],
  description: 'Evalúa código JavaScript arbitrario (solo dueño).',
  owner: true,
  async execute(m, ctx) {
    const { bot, prefix, db, utils, handler, personality } = ctx;
    const afterPrefix = m.body.slice(prefix.length).trim();
    const invoked = afterPrefix.split(/\s+/)[0] || '';
    const code = afterPrefix.slice(invoked.length).trim();
    if (!code) {
      return m.reply(`> ${personality.emoji('🌳')} Ingresa código JavaScript para evaluar.`);
    }

    const sock = bot.sock;
    const reply = (payload, opts) => m.reply(payload, opts);
    const scope = { m, sock, bot, db, utils, handler, personality, reply, ctx, bugleys, fs, path, crypto, inspect };
    const keys = Object.keys(scope);
    const vals = Object.values(scope);
    const run = body => new AsyncFunction(...keys, body)(...vals);

    try {
      let result;
      try {
        result = await run(`return (\n${code}\n)`);
      } catch (err) {
        if (!(err instanceof SyntaxError)) throw err;
        result = await run(code);
      }
      const out = typeof result === 'string' ? result : inspect(result, { depth: 2 });
      await m.reply(`${personality.emoji('✅')} *Resultado:*\n\`\`\`\n${(out || 'undefined').slice(0, 60000)}\n\`\`\``);
    } catch (err) {
      await m.reply(`${personality.emoji('❌')} *Error:*\n\`\`\`\n${err?.stack ?? err}\n\`\`\``);
    }
  },
};
