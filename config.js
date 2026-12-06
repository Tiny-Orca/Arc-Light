export const config = Object.freeze({
  botName: 'ArcLight',
  img: 'https://i.ibb.co/Xrk0HwJN/IMG-20261129-WA0010.jpg',
  apiUrl: 'https://intapi.duckdns.org',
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

globalThis.api = (path, params = {}, opts = {}) => {
  const q = new URLSearchParams(params).toString();
  return fetch(`${config.apiUrl}${path}${q ? `?${q}` : ''}`, {
    signal: AbortSignal.timeout(opts.timeout ?? 60000),
    ...opts,
  });
};

Object.assign(globalThis, config, { config });

export default config;
