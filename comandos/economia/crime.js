import db from '../../libreria/db.js';

const fmt = n => Number(n || 0).toLocaleString('en-US');
const frase = l => l[Math.floor(Math.random() * l.length)];
const fmtCd = ms => {
  const s = Math.ceil(ms / 1000);
  return s >= 60 ? `${Math.floor(s / 60)} minutos${s % 60 ? ` y ${s % 60} segundos` : ''}` : `${s} segundos`;
};

export default {
  name: 'crime',
  aliases: ['crimen'],
  description: 'Ganar coins cometiendo crímenes... o perderlos.',

  async execute(m, { personality }) {
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('🍁');
    const user = db.getUser(m.sender);
    const restante = (user.crimeCooldown || 0) - Date.now();
    if (restante > 0) return m.reply(`> ${e2} Espera *${fmtCd(restante)}* para volver a intentarlo.`);

    const crimeCooldown = Date.now() + 7 * 60 * 1000;
    if (Math.random() < 0.4) {
      const ganancia = 5500 + Math.floor(Math.random() * 2000);
      db.updateUser(m.sender, { coins: (user.coins || 0) + ganancia, crimeCooldown });
      return m.reply(`${e1} *¡Salió bien!* ${e3}\n> ${e2} ${frase(exitos)} *¥${fmt(ganancia)}*.`);
    }

    const perdida = Math.min(4000 + Math.floor(Math.random() * 2000), user.coins || 0);
    db.updateUser(m.sender, { coins: (user.coins || 0) - perdida, crimeCooldown });
    return m.reply(`${e1} *¡Te atraparon!* ${e3}\n> ${e2} ${frase(fracasos)} *¥${fmt(perdida)}*.`);
  },
};

const exitos = [
  'Vendiste la contraseña del wifi de tu ex por',
  'Dijiste que eras hacker y alguien te pagó por "recuperar" su cuenta, ganaste',
  'Hackeaste un cajero automático y retiraste',
  'Te hiciste pasar por repartidor y te quedaste con un paquete valorado en',
  'Vendiste una réplica como pieza original a un coleccionista por',
  'Falsificaste entradas VIP para un concierto y ganaste',
  'Creaste un sitio falso de caridad y recaudaste',
  'Vaciaste una cartera olvidada en un restaurante y encontraste',
  'Clonaste un lector de tarjetas en una tienda y obtuviste',
  'Sobornaste a un guardia y te llevaste',
  'Cobraste el seguro del coche de un primo tras "accidente" y recibiste',
  'Tocaste el timbre de una casa y robaste el paquete que acababan de dejar, lo vendiste por',
  'Te hiciste pasar por técnico del banco y un abuelito te pasó su clave, vaciaste',
  'Robaste el dispensador de monedas de un centro comercial y te llevaste',
  'Revendiste cuentas de un juego clonadas y sacaste',
  'Fingiste una lesión laboral y el seguro te pagó',
  'Cambiaste los precios en una tienda por tu cuenta y te llevaste',
  'Vendiste exámenes filtrados de una universidad y ganaste'
];

const fracasos = [
  'Dijiste que eras hacker y terminaste hackeado, perdiste',
  'Intentaste vender un reloj falso y el comprador te denunció, perdiste',
  'Olvidaste ocultar tu IP y fuiste rastreado, pagaste una multa de',
  'Una cámara oculta grabó tu robo y perdiste',
  'La alarma silenciosa de la joyería te delató, perdiste',
  'El GPS del coche de lujo alertó a la policía, perdiste',
  'Tropezaste escapando con la mercancía y te atraparon, perdiste',
  'El banco bloqueó la transacción y te cobró una penalización de',
  'El abuelito que estafaste resultó ser jubilado de la policía, perdiste',
  'El paquete que robaste era una caja de huevos que se rompió, perdiste',
  'Tu cómplice te vendió a cambio de reducir su condena, perdiste',
  'El estafador al que estafaste era tu jefe, te despidió y te robó',
  'Pusiste la multa a nombre de tu madre y ella te vació la cuenta, perdiste'
];
