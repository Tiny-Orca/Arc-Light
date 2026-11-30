export const config = Object.freeze({
  botName: 'ArcLight',
  img: 'https://i.ibb.co/Xrk0HwJN/IMG-20261129-WA0010.jpg',
  sessionDir: './session',
  commandsDir: './comandos',
  prefixes: ['!', '.', '/'],
  owners: [
    '50498273976',
    '51921826291'
  ],
  connection: {
    maxRetries: 10,
    markOnlineOnConnect: true,
  },
});

export default config;
