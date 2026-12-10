import db from '../../libreria/db.js';

const fmt = n => Number(n || 0).toLocaleString('en-US');
const PERIODO = 24 * 60 * 60 * 1000;
const MAX_RACHA = 200;
const premioDe = racha => Math.min(30000 + (racha - 1) * 5000, 200000);
const fmtCd = ms => {
  const s = Math.ceil(ms / 1000);
  const h = Math.floor(s / 3600);
  const min = Math.floor((s % 3600) / 60);
  return h ? `${h} horas${min ? ` y ${min} minutos` : ''}` : `${min} minutos`;
};

export default {
  name: 'daily',
  aliases: ['diario'],
  description: 'Reclamar tu recompensa diaria (con racha).',

  async execute(m, { personality }) {
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('🍁');
    const user = db.getUser(m.sender);
    const ahora = Date.now();
    const transcurrido = ahora - (user.lastDaily || 0);
    if (user.lastDaily && transcurrido < PERIODO) {
      return m.reply(`> ${e2} Ya reclamaste tu recompensa diaria. Vuelve en *${fmtCd(PERIODO - transcurrido)}*.`);
    }

    const perdida = (user.streak || 0) > 0 && transcurrido > PERIODO * 2;
    const racha = perdida ? 1 : Math.min((user.streak || 0) + 1, MAX_RACHA);
    const premio = premioDe(racha);
    db.updateUser(m.sender, { coins: (user.coins || 0) + premio, streak: racha, lastDaily: ahora });

    const lineas = [
      `${e1} *Recompensa diaria* ${e3}`,
      `> ${e2} ¡Día *${racha}* de racha! Recibiste *¥${fmt(premio)}*.`
    ];
    if (racha >= MAX_RACHA) lineas.push(`> • ¡Racha máxima alcanzada!`);
    else lineas.push(`> • Mañana (día *${racha + 1}*) recibirás *¥${fmt(premioDe(racha + 1))}*.`);
    if (perdida) lineas.push(`> • Perdiste tu racha anterior.`);
    return m.reply(lineas.join('\n'));
  },
};
