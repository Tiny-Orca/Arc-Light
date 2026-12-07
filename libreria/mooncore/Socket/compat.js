// Made by Rabbit Xmd · Mr Rabbit. Don't claim this code.
//
// Mooncore never imports a Baileys package. It only reads a few things off the socket you hand it, so
// any Baileys build or fork works as long as it exposes them. `checkSocket` lists what is missing and
// `adapters` lets you plug in your own version of a function a build names differently.

const isFn = (value) => typeof value === 'function';

/** What the call module reads from a socket. `path` is for messages, `ok` says if this socket has it. */
const REQUIRED = [
    ['authState.creds', (s) => !!s.authState?.creds],
    ['authState.keys.get', (s) => isFn(s.authState?.keys?.get)],
    ['ws.on', (s) => isFn(s.ws?.on)],
    ['sendNode', (s) => isFn(s.sendNode)],
    ['assertSessions', (s) => isFn(s.assertSessions)],
    ['getUSyncDevices', (s) => isFn(s.getUSyncDevices)],
    ['signalRepository.encryptMessage', (s) => isFn(s.signalRepository?.encryptMessage)],
    ['signalRepository.decryptMessage', (s) => isFn(s.signalRepository?.decryptMessage)]
];

/** Nice to have. Calls still work without these, with a weaker LID lookup. */
const OPTIONAL = [['signalRepository.lidMapping.getLIDForPN', (s) => isFn(s.signalRepository?.lidMapping?.getLIDForPN)]];

const ADAPTER_KEYS = ['sendNode', 'assertSessions', 'getUSyncDevices', 'encryptMessage', 'decryptMessage'];

/**
 * Returns a socket view with your `adapters` applied. With no adapters the socket itself is returned.
 * Adapters: sendNode, assertSessions, getUSyncDevices, encryptMessage, decryptMessage.
 */
export function adaptSocket(sock, adapters) {
    if (!adapters || typeof adapters !== 'object') return sock;
    const unknown = Object.keys(adapters).filter((key) => !ADAPTER_KEYS.includes(key));
    if (unknown.length) {
        throw new TypeError(`mooncore: unknown adapter ${unknown.join(', ')} (allowed: ${ADAPTER_KEYS.join(', ')})`);
    }
    const view = Object.create(sock);
    const repo = Object.create(sock.signalRepository ?? null);
    for (const key of ['sendNode', 'assertSessions', 'getUSyncDevices']) {
        if (adapters[key]) view[key] = adapters[key];
    }
    if (adapters.encryptMessage) repo.encryptMessage = adapters.encryptMessage;
    if (adapters.decryptMessage) repo.decryptMessage = adapters.decryptMessage;
    view.signalRepository = repo;
    return view;
}

/**
 * Checks a socket without touching it.
 * Returns `{ ok, missing, optionalMissing }`; `ok` is true when nothing required is missing.
 */
export function checkSocket(sock, adapters) {
    if (!sock || typeof sock !== 'object') {
        return { ok: false, missing: ['a socket (got ' + typeof sock + ')'], optionalMissing: [] };
    }
    const view = adaptSocket(sock, adapters);
    const missing = REQUIRED.filter(([, ok]) => !ok(view)).map(([path]) => path);
    const optionalMissing = OPTIONAL.filter(([, ok]) => !ok(view)).map(([path]) => path);
    return { ok: missing.length === 0, missing, optionalMissing };
}
