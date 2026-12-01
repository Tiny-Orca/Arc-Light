import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

export default {
  name: 'pull',
  aliases: ['update', 'gitpull'],
  description: 'Actualiza el repositorio con git pull',
  owner: true,
  async execute(m, { personality, handler }) {
    await m.react('🕓');
    try {
      const { stdout, stderr } = await execAsync('git pull');
      const output = (stdout || stderr || 'Sin salida.').trim();
      if (!/already up to date/i.test(output)) await handler.loadPlugins();
      await m.reply(`> ${personality.emoji('🌳')} *Git Pull*\n\`\`\`\n${output}\n\`\`\``);
      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> Error: ${(err.stderr || err.message).trim()}`);
    }
  },
};
