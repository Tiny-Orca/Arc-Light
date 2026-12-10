import db from '../../libreria/db.js';

const fmt = n => Number(n || 0).toLocaleString('en-US');
const frase = l => l[Math.floor(Math.random() * l.length)];
const fmtCd = ms => {
  const s = Math.ceil(ms / 1000);
  return s >= 60 ? `${Math.floor(s / 60)} minutos${s % 60 ? ` y ${s % 60} segundos` : ''}` : `${s} segundos`;
};

export default {
  name: 'work',
  aliases: ['trabajar', 'w'],
  description: 'Recibir ingresos por una actividad laboral.',

  async execute(m, { personality, prefix, command }) {
    const e1 = personality.emoji('🍙');
    const e2 = personality.emoji('🌳');
    const e3 = personality.emoji('🍁');
    const user = db.getUser(m.sender);
    const restante = (user.workCooldown || 0) - Date.now();
    if (restante > 0) {
      return m.reply(`> ${e2} Espera *${fmtCd(restante)}* para usar \`${prefix + command}\` de nuevo.\n> • Mientras tanto prueba \`${prefix}crime\` o \`${prefix}daily\`.`);
    }
    const ganancia = 2000 + Math.floor(Math.random() * 2000);
    db.updateUser(m.sender, { coins: (user.coins || 0) + ganancia, workCooldown: Date.now() + 3 * 60 * 1000 });
    return m.reply(`${e1} *Trabajo* ${e3}\n> ${e2} ${frase(trabajos)} *¥${fmt(ganancia)}*.`);
  },
};

const trabajos = [
  'Trabajaste como repartidor de comida y te dieron',
  'Diseñaste una página web para un cliente y ganaste',
  'Atendiste la barra de una cafetería y recibiste',
  'Fotografiaste una boda y te pagaron',
  'Cuidaste mascotas durante el fin de semana y obtuviste',
  'Narraste un audiolibro y recibiste',
  'Diste clases particulares de matemáticas y ganaste',
  'Pintaste un mural para una cafetería y te dieron',
  'Trabajaste como DJ en una fiesta y ganaste',
  'Hiciste de guía turístico y recibiste',
  'Preparaste sushi en un restaurante y ganaste',
  'Reparaste computadoras a domicilio y obtuviste',
  'Trabajaste en una granja orgánica y te pagaron',
  'Organizaste una feria de arte y recibiste',
  'Escribiste artículos como freelance y ganaste',
  'Arreglaste bicicletas en un taller y obtuviste',
  'Diste clases de surf y recibiste',
  'Manejaste el sonido en un concierto y ganaste',
  'Desarrollaste una aplicación móvil y te pagaron',
  'Trabajaste como estilista y ganaste',
  'Atendiste una librería y recibiste',
  'Editaste un video viral y obtuviste',
  'Trabajaste como traductor de documentos y ganaste',
  'Operaste un dron para una filmación y recibiste',
  'Hiciste un catálogo de fotografías y te pagaron',
  'Trabajaste como barista de especialidad y ganaste',
  'Entrenaste mascotas y obtuviste',
  'Diste un taller de manualidades y recibiste',
  'Cubriste un turno de guardia nocturna y te pagaron',
  'Trabajaste como chef personal y ganaste',
  'Tocaste la batería en un estudio de grabación y te pagaron',
  'Fuiste acomodador en un cine y recibiste',
  'Reparaste muebles antiguos y obtuviste',
  'Paseaste perros por el parque y te pagaron',
  'Organizaste la boda de alguien y ganaste',
  'Trabajaste de extra en un set de filmación y recibiste',
  'Diseñaste logos para emprendimientos y ganaste',
  'Impartiste una clase de yoga y obtuviste',
  'Vendiste limonada artesanal y te pagaron',
  'Programaste un videojuego indie y ganaste',
  'Cuidaste un jardín botánico y recibiste'
];
