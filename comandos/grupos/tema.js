import { randomBytes, hkdfSync, createCipheriv, createHmac, createHash } from 'crypto';
import { mkdtemp, writeFile, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { lookup } from 'dns/promises';
import { BlockList } from 'net';
import { request } from 'https';
import * as bugleys from 'bugleys';

const { proto } = bugleys;
const writer = () => proto.Message.encode(proto.Message.create({}));

const colors = Object.freeze({
  rosa: 'ff69b4', pink: 'ff69b4',
  azul: '1e90ff', biru: '1e90ff',
  morado: '9b59b6', ungu: '9b59b6',
  negro: '121212', hitam: '121212',
  verde: '2ecc71', hijau: '2ecc71',
  rojo: 'e74c3c', merah: 'e74c3c',
  amarillo: 'f1c40f', kuning: 'f1c40f',
  naranja: 'e67e22', oren: 'e67e22',
  blanco: 'f5f6fa', putih: 'f5f6fa'
});

export default {
  name: 'tema',
  aliases: ['settema', 'theme', 'temagc', 'wallpaper'],
  description: 'Cambia el color o fondo del grupo',

  async execute(m, { personality, bot, text, args, prefix = '.', isOwner = false }) {
    const client = bot?.sock;
    const chat = m.chat || m.key?.remoteJid || '';

    if (!chat.endsWith('@g.us')) {
      return m.reply(`> ${personality.emoji('ðŸŒ³')} Este comando solo funciona en grupos.`);
    }

    if (!client) return m.reply('> Error: No se recibiÃ³ la conexiÃ³n de WhatsApp.');

    const theme = new GroupTheme(client);
    const q = String(text ?? (args || []).join(' ')).trim();
    const target = theme.extractMedia(m);
    const reset = /^(reset|restablecer|clear|hapus|limpar)$/i.test(q);
    const preset = Object.hasOwn(colors, q.toLowerCase()) ? colors[q.toLowerCase()] : null;
    const hex = preset || (/^#?[0-9a-f]{6}$/i.test(q) ? q.replace(/^#/, '') : null);
    const url = /^https?:\/\/\S+$/i.test(q) ? q : null;

    try {
      let meta = await theme.getMetadata(chat);
      const me = client.authState?.creds?.me || client.user || {};
      const senderIds = [m.sender, m.key?.participant, m.key?.participantAlt];
      const botIds = [me.id, me.lid, me.phoneNumber, client.user?.id, client.user?.lid, client.user?.phoneNumber];

      const checkPermissions = async metadata => {
        if (isOwner !== true && !(await theme.isAdmin(metadata, senderIds))) {
          return `> ${personality.emoji('ðŸŒ³')} Solo los administradores del grupo o el propietario del bot pueden cambiar el tema.`;
        }
        if (metadata.restrict && !(await theme.isAdmin(metadata, botIds))) {
          return `> ${personality.emoji('ðŸŒ³')} El bot debe ser administrador para modificar la configuraciÃ³n de este grupo.`;
        }
        return null;
      };

      const denied = await checkPermissions(meta);
      if (denied) return m.reply(denied);

      if (!q && !target) {
        return m.reply(`${personality.emoji('ðŸ™')} *Tema del grupo*\n\n\`Color HEX:\` ${prefix}tema #ff69b4\n\`Color rÃ¡pido:\` ${prefix}tema rosa\n\`Colores:\` rosa, azul, morado, negro, verde, rojo, amarillo, naranja y blanco.\n\`Imagen:\` Responde a una foto o documento de imagen con ${prefix}tema.\n\`Enlace:\` ${prefix}tema https://ejemplo.com/fondo.jpg\n\`Restablecer:\` ${prefix}tema reset`);
      }

      if (!reset && !hex && !target && !url) {
        return m.reply(`> ${personality.emoji('ðŸŒ³')} Formato no vÃ¡lido. Usa ${prefix}tema para ver las opciones.`);
      }

      await theme.react(m, 'ðŸ•“');
      const payload = { settingTimestampMs: Date.now() };
      let label;

      if (reset) {
        payload.clearTheme = true;
        label = 'Tema predeterminado';
      } else if (hex) {
        const argb = (0xff000000 | Number.parseInt(hex, 16)) >>> 0;
        payload.solidColor = {
          backgroundLightArgb: argb,
          backgroundDarkArgb: argb,
          isDoodleEnabled: true
        };
        label = `Color #${hex.toUpperCase()}`;
      } else {
        const image = target ? await theme.downloadMedia(target) : await theme.downloadUrl(url);
        const uploaded = await theme.upload(image);
        payload.customImage = { ...uploaded, dimLevel: 0 };
        label = target ? 'Fondo personalizado' : 'Fondo desde URL';
        meta = await theme.getMetadata(chat);
        const deniedAfterUpload = await checkPermissions(meta);
        if (deniedAfterUpload) {
          await theme.react(m, 'âŒ');
          return m.reply(deniedAfterUpload);
        }
      }

      payload.settingTimestampMs = Date.now();
      await theme.send(chat, meta, me, payload);
      await theme.react(m, 'âœ…');
      return m.reply(`${personality.emoji('ðŸ™')} *Tema del grupo enviado*\n\`Tema:\` ${label}`);
    } catch (err) {
      await theme.react(m, 'âŒ');
      return m.reply(`> Error: ${err.message || 'No se pudo cambiar el tema.'}`);
    }
  }
};

class GroupTheme {
  #sock;
  #maxBytes = 10 * 1024 * 1024;
  #blocked = new BlockList();
  #headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'Accept-Language': 'es-PE,es-419;q=0.9,es;q=0.8,en;q=0.7'
  };

  constructor(sock) {
    this.#sock = sock;
    for (const [network, prefix] of [
      ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10],
      ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
      ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24],
      ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
      ['203.0.113.0', 24], ['224.0.0.0', 3]
    ]) this.#blocked.addSubnet(network, prefix, 'ipv4');
  }

  async getMetadata(chat) {
    const sock = this.#sock;
    let meta;
    if (typeof sock.query === 'function' && typeof bugleys.extractGroupMetadata === 'function') {
      const result = await sock.query({
        tag: 'iq',
        attrs: { type: 'get', xmlns: 'w:g2', to: chat },
        content: [{ tag: 'query', attrs: { request: 'interactive' } }]
      });
      meta = await bugleys.extractGroupMetadata(result);
    } else if (typeof sock.groupMetadata === 'function') {
      meta = await sock.groupMetadata(chat);
    } else {
      throw new Error('La conexiÃ³n no permite consultar los metadatos del grupo.');
    }
    if (!Array.isArray(meta?.participants) || !meta.participants.length || (meta.id && meta.id !== chat)) {
      throw new Error('No se pudieron verificar los participantes del grupo.');
    }
    return meta;
  }

  #jid(value) {
    if (typeof value !== 'string') return '';
    const jid = value.trim().replace(/:\d+(?=@)/, '').replace(/@c\.us$/, '@s.whatsapp.net');
    return /^\d+@(?:s\.whatsapp\.net|lid)$/.test(jid) ? jid : '';
  }

  async isAdmin(meta, ids) {
    const normalized = new Set(ids.map(id => this.#jid(id)).filter(Boolean));
    if (!normalized.size) return false;

    const admins = meta.participants.filter(p => p && (
      p.admin === 'admin' || p.admin === 'superadmin' ||
      (p.admin === undefined && (p.isAdmin === true || p.isSuperAdmin === true))
    ));
    const matches = () => admins.some(p => [p.id, p.jid, p.lid, p.phoneNumber, p.pn].some(id => normalized.has(this.#jid(id))));
    if (matches()) return true;

    const mapping = this.#sock.signalRepository?.lidMapping;
    for (const jid of [...normalized]) {
      try {
        const alternate = jid.endsWith('@lid')
          ? await mapping?.getPNForLID?.(jid)
          : await mapping?.getLIDForPN?.(jid);
        const resolved = this.#jid(alternate);
        if (resolved) normalized.add(resolved);
      } catch {}
    }
    return matches();
  }

  async react(m, emoji) {
    try {
      if (typeof m.react === 'function') await m.react(emoji);
      else await this.#sock.sendMessage(m.chat || m.key?.remoteJid, { react: { text: emoji, key: m.key } });
    } catch {}
  }

  #findMedia(obj, depth = 0, hint = '') {
    if (!obj || typeof obj !== 'object' || depth > 7) return null;
    if (obj.viewOnce || obj.viewOnceMessage || obj.viewOnceMessageV2 || obj.viewOnceMessageV2Extension || /viewonce/i.test(obj.type || obj.mtype || '')) return null;

    if (obj.imageMessage) return this.#findMedia(obj.imageMessage, depth + 1, 'image');
    if (obj.documentMessage && /^image\//i.test(obj.documentMessage.mimetype || '')) {
      return this.#findMedia(obj.documentMessage, depth + 1, 'document');
    }

    for (const wrapper of ['ephemeralMessage', 'documentWithCaptionMessage', 'editedMessage']) {
      if (obj[wrapper]?.message) {
        const found = this.#findMedia(obj[wrapper].message, depth + 1, hint);
        if (found) return found;
      }
    }

    if (obj.mediaKey && (obj.directPath || obj.url)) {
      const mime = String(obj.mimetype || '');
      if (hint === 'image' || /^image\//i.test(mime)) {
        return { media: obj, dlType: hint === 'document' ? 'document' : 'image' };
      }
    }

    const type = String(obj.type || obj.mtype || '');
    const nextHint = /document/i.test(type) ? 'document' : /image/i.test(type) ? 'image' : hint;
    for (const nested of [obj.message, obj.fakeObj?.message, obj.msg]) {
      const found = this.#findMedia(nested, depth + 1, nextHint);
      if (found) return found;
    }
    return null;
  }

  extractMedia(m) {
    for (const holder of [m.quoted, m]) {
      if (!holder) continue;
      const found = this.#findMedia(holder);
      if (found) return { holder, ...found };
      const type = holder.type || holder.mtype;
      if (holder.viewOnce || holder.msg?.viewOnce || /viewonce/i.test(String(type)) || holder.message?.viewOnceMessage || holder.message?.viewOnceMessageV2 || holder.message?.viewOnceMessageV2Extension) continue;
      if (typeof holder.download === 'function' && (type === 'imageMessage' || (type === 'documentMessage' && /^image\//i.test(holder.msg?.mimetype || '')))) {
        return { holder, media: holder.msg || {}, dlType: type === 'documentMessage' ? 'document' : 'image' };
      }
    }
    return null;
  }

  #validateImage(buffer) {
    if (!Buffer.isBuffer(buffer) || !buffer.length) throw new Error('La imagen estÃ¡ vacÃ­a.');
    if (buffer.length > this.#maxBytes) throw new Error('La imagen supera el lÃ­mite de 10 MB.');
    return buffer;
  }

  async downloadMedia({ holder, media, dlType }) {
    if (Number(media.fileLength || 0) > this.#maxBytes) throw new Error('La imagen supera el lÃ­mite de 10 MB.');
    if (typeof bugleys.downloadContentFromMessage === 'function' && media.mediaKey && (media.directPath || media.url)) {
      const stream = await bugleys.downloadContentFromMessage(media, dlType);
      const chunks = [];
      let size = 0;
      for await (const part of stream) {
        size += part.length;
        if (size > this.#maxBytes) throw new Error('La imagen supera el lÃ­mite de 10 MB.');
        chunks.push(part);
      }
      return this.#validateImage(Buffer.concat(chunks));
    }
    if (typeof holder?.download !== 'function') throw new Error('No se pudo descargar la imagen.');
    const buffer = await holder.download();
    return this.#validateImage(buffer);
  }

  async downloadUrl(input, redirects = 0) {
    if (redirects > 3) throw new Error('Demasiadas redirecciones.');
    const url = new URL(input);
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) {
      throw new Error('Usa una URL HTTPS pÃºblica sin credenciales.');
    }

    const addresses = await lookup(url.hostname, { family: 4, all: true });
    if (!addresses.length || addresses.some(a => this.#blocked.check(a.address, 'ipv4'))) {
      throw new Error('No se permiten direcciones privadas o reservadas.');
    }
    const address = addresses[0].address;

    return new Promise((resolve, reject) => {
      const req = request(url, {
        method: 'GET',
        family: 4,
        agent: false,
        lookup: (_host, options, callback) => options.all
          ? callback(null, [{ address, family: 4 }])
          : callback(null, address, 4),
        headers: {
          ...this.#headers,
          Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
        },
        signal: AbortSignal.timeout(20000)
      }, res => {
        const status = res.statusCode || 0;
        res.on('error', reject);
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
          res.destroy();
          try { resolve(this.downloadUrl(new URL(res.headers.location, url).href, redirects + 1)); }
          catch (err) { reject(err); }
          return;
        }
        if (status < 200 || status >= 300 || !/^image\//i.test(res.headers['content-type'] || '')) {
          res.destroy();
          reject(new Error(status >= 200 && status < 300 ? 'La URL no devuelve una imagen.' : `HTTP ${status}`));
          return;
        }
        if (Number(res.headers['content-length']) > this.#maxBytes) {
          res.destroy();
          reject(new Error('La imagen supera el lÃ­mite de 10 MB.'));
          return;
        }
        const chunks = [];
        let size = 0;
        res.on('data', chunk => {
          size += chunk.length;
          if (size > this.#maxBytes) {
            reject(new Error('La imagen supera el lÃ­mite de 10 MB.'));
            res.destroy();
          } else chunks.push(chunk);
        });
        res.on('end', () => {
          try { resolve(this.#validateImage(Buffer.concat(chunks))); }
          catch (err) { reject(err); }
        });
        res.on('aborted', () => reject(new Error('La descarga fue interrumpida.')));
      });
      req.on('error', reject);
      req.end();
    });
  }

  #encrypt(image) {
    const mediaKey = randomBytes(32);
    const expanded = Buffer.from(hkdfSync('sha256', mediaKey, Buffer.alloc(32), Buffer.from('WhatsApp Chat Wallpaper Keys'), 112));
    const iv = expanded.subarray(0, 16);
    const cipher = createCipheriv('aes-256-cbc', expanded.subarray(16, 48), iv);
    const encrypted = Buffer.concat([cipher.update(image), cipher.final()]);
    const mac = createHmac('sha256', expanded.subarray(48, 80)).update(Buffer.concat([iv, encrypted])).digest().subarray(0, 10);
    const encFile = Buffer.concat([encrypted, mac]);
    return {
      encFile,
      mediaKey,
      fileSha256: createHash('sha256').update(image).digest(),
      fileEncSha256: createHash('sha256').update(encFile).digest()
    };
  }

  async #uploadDirect(encFile, hash) {
    const sock = this.#sock;
    if (typeof sock.refreshMediaConn !== 'function') return null;
    const mediaConn = await sock.refreshMediaConn(false).catch(() => null) || await sock.refreshMediaConn(true).catch(() => null);
    if (!mediaConn?.auth) return null;
    const token = hash.toString('base64url');
    const hosts = mediaConn.hosts?.length ? mediaConn.hosts : [{ hostname: 'mmg.whatsapp.net' }];

    for (const entry of hosts) {
      const host = String(entry.hostname || entry);
      if (!/^(?:[a-z0-9-]+\.)*whatsapp\.net$/i.test(host)) continue;
      const url = new URL(`/mms/chat-wallpaper-image/${encodeURIComponent(token)}`, `https://${host}`);
      url.searchParams.set('auth', mediaConn.auth);
      url.searchParams.set('token', token);
      try {
        const res = await fetch(url, {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(30000),
          headers: {
            ...this.#headers,
            Accept: 'application/json,text/plain,*/*',
            'Content-Type': 'application/octet-stream',
            Origin: 'https://web.whatsapp.com'
          },
          body: encFile
        });
        if (!res.ok) continue;
        const json = await res.json();
        const directPath = json?.direct_path || json?.directPath;
        if (directPath) return directPath;
      } catch {}
    }
    return null;
  }

  async upload(image) {
    const { encFile, ...keys } = this.#encrypt(this.#validateImage(image));
    const directPath = await this.#uploadDirect(encFile, keys.fileEncSha256);
    if (directPath) return { directPath, ...keys };

    if (typeof this.#sock.waUploadToServer !== 'function') throw new Error('La conexiÃ³n no admite la carga del fondo.');
    const dir = await mkdtemp(join(tmpdir(), 'wallpaper-'));
    const file = join(dir, 'wallpaper.enc');
    try {
      await writeFile(file, encFile);
      const uploaded = await this.#sock.waUploadToServer(file, {
        fileEncSha256B64: keys.fileEncSha256.toString('base64'),
        mediaType: 'image'
      });
      if (!uploaded?.directPath) throw new Error('El servidor no devolviÃ³ la ruta del fondo.');
      return { directPath: uploaded.directPath, ...keys };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  #encode(theme) {
    const ChatThemeSetting = proto?.Message?.ChatThemeSetting;
    if (ChatThemeSetting?.encode) {
      return ChatThemeSetting.encode(ChatThemeSetting.create(theme)).finish();
    }
    const w = writer().uint32(8).int64(theme.settingTimestampMs);
    if (theme.clearTheme) w.uint32(16).bool(true);
    else if (theme.solidColor) {
      const c = theme.solidColor;
      w.uint32(90).fork().uint32(13).fixed32(c.backgroundLightArgb).uint32(21).fixed32(c.backgroundDarkArgb).uint32(24).bool(c.isDoodleEnabled).ldelim();
    } else if (theme.customImage) {
      const c = theme.customImage;
      w.uint32(106).fork().uint32(10).string(c.directPath).uint32(18).bytes(c.mediaKey).uint32(26).bytes(c.fileEncSha256).uint32(34).bytes(c.fileSha256).uint32(45).float(c.dimLevel).ldelim();
    }
    return w.finish();
  }

  async send(chat, meta, me, payload) {
    const sock = this.#sock;
    if (!proto?.Message?.encode || typeof sock.signalRepository?.encryptGroupMessage !== 'function' || typeof sock.sendNode !== 'function' || typeof bugleys.writeRandomPadMax16 !== 'function' || typeof bugleys.generateMessageIDV2 !== 'function') {
      throw new Error('La versiÃ³n instalada de bugleys no expone las funciones necesarias para temas grupales.');
    }
    const themeBytes = this.#encode(payload);
    const message = writer().uint32(98).fork().uint32(16).int32(34).uint32(242).bytes(themeBytes).ldelim().finish();
    const mode = meta.addressingMode || (me.lid ? 'lid' : 'pn');
    const meId = mode === 'lid' ? me.lid || (me.id?.endsWith('@lid') ? me.id : null) : me.id;
    if (!meId || !me.id) throw new Error('No se pudo identificar la cuenta del bot.');
    const { ciphertext } = await sock.signalRepository.encryptGroupMessage({
      group: chat,
      data: bugleys.writeRandomPadMax16(message),
      meId
    });
    await sock.sendNode({
      tag: 'message',
      attrs: {
        id: bugleys.generateMessageIDV2(me.id),
        to: chat,
        type: 'media',
        addressing_mode: mode
      },
      content: [{
        tag: 'enc',
        attrs: { v: '2', type: 'skmsg', mediatype: 'chat_theme' },
        content: ciphertext
      }]
    });
  }
}
