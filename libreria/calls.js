import { attachCalls, attachVoiceAgent, loadAgent } from './mooncore/index.js';

const cleanupsByCalls = new WeakMap();
const voiceAgentByCalls = new WeakMap();
const voiceKeyByCalls = new WeakMap();

const callsLogger = {
  trace: () => {},
  debug: () => {},
  info: () => {},
  warn: (msg, meta) => console.warn('[Mooncore]', msg, meta || ''),
  error: (msg, meta) => console.error('[Mooncore]', msg, meta || ''),
  child: () => callsLogger,
};

export async function withNormalizedMeLid(sock) {
  const me = sock?.authState?.creds?.me;
  if (!me?.id) return sock;

  let lid = me.lid;
  if (!lid && sock.signalRepository?.lidMapping?.getLIDForPN) {
    try {
      lid = await sock.signalRepository.lidMapping.getLIDForPN(me.id);
    } catch {}
  }
  if (!lid) return sock;

  const devMatch = /:(\d+)@/.exec(me.id);
  const lidHasDev = /:(\d+)@/.test(lid);
  const normalizedLid = !lidHasDev && devMatch ? lid.replace('@', `:${devMatch[1]}@`) : lid;
  if (normalizedLid === me.lid) return sock;

  const view = Object.create(sock);
  view.authState = {
    ...sock.authState,
    creds: {
      ...sock.authState.creds,
      me: { ...me, lid: normalizedLid },
    },
  };
  return view;
}

export function registerCallCleanup(calls, fn) {
  if (!calls || typeof fn !== 'function') return () => {};
  let set = cleanupsByCalls.get(calls);
  if (!set) {
    set = new Set();
    cleanupsByCalls.set(calls, set);
  }
  set.add(fn);
  return () => set.delete(fn);
}

export async function attachBotCalls(sock, attachFn = attachCalls) {
  if (!sock) return null;
  const wrapped = await withNormalizedMeLid(sock);
  const adapters = typeof sock.sendNode === 'function'
    ? {
        sendNode: async (node) => {
          const child = Array.isArray(node?.content) ? node.content[0] : null;
          if (child?.tag === 'offer' && child?.attrs?.['group-jid']) {
            const groupInfo = Array.isArray(child.content) ? child.content.find((c) => c?.tag === 'group_info') : null;
            const users = (groupInfo?.content || []).map((u) => ({
              jid: u?.attrs?.jid,
              devices: (u?.content || []).map((d) => d?.attrs?.jid),
            }));
            console.log('[Mooncore GroupOffer]', JSON.stringify({
              callCreator: child.attrs['call-creator'],
              groupJid: child.attrs['group-jid'],
              users,
            }));
          }
          return await sock.sendNode(node);
        },
      }
    : undefined;

  return await attachFn(wrapped, { logger: callsLogger, ...(adapters && { adapters }) });
}

export function getVoiceAgent(calls) {
  return (calls && voiceAgentByCalls.get(calls)) || null;
}

export function getVoiceAgentKey(calls) {
  return (calls && voiceKeyByCalls.get(calls)) || process.env.GEMINI_API_KEY || null;
}

export function stopVoiceAgent(calls) {
  const agent = getVoiceAgent(calls);
  if (!agent) return false;
  voiceAgentByCalls.delete(calls);
  try {
    agent.stop?.();
  } catch {}
  return true;
}

export async function startVoiceAgent(calls, options = {}, attachAgentFn = attachVoiceAgent) {
  if (!calls) throw new Error('Calls no inicializado.');
  if (options.apiKey) voiceKeyByCalls.set(calls, options.apiKey);
  stopVoiceAgent(calls);
  const { baseConnect, ...rest } = options;
  const connect = rest.connect ?? (async (connectOpts, handlers = {}) => {
    const fn = baseConnect ?? (await loadAgent()).connectGeminiLive;
    return await fn(connectOpts, { ...handlers, interrupted: () => {} });
  });
  const agent = await attachAgentFn(calls, {
    logger: callsLogger,
    ...rest,
    connect,
  });
  voiceAgentByCalls.set(calls, agent);
  return agent;
}

export async function callWithVoiceAgent(calls, peerJid, options = {}, attachAgentFn = attachVoiceAgent) {
  if (!calls?.voip) throw new Error('Calls no inicializado.');
  let agent = getVoiceAgent(calls);
  if (!agent) {
    agent = await startVoiceAgent(calls, options, attachAgentFn);
  }
  const callId = await calls.voip.startCall({ peerJid });
  const callObj = calls.voip.getCall(callId) || { callId };
  agent.sessions?.set?.(callId, { call: callObj, pending: true });
  return { callId, agent };
}

export async function detachBotCalls(calls) {
  if (!calls) return;
  stopVoiceAgent(calls);
  const set = cleanupsByCalls.get(calls);
  if (set) {
    cleanupsByCalls.delete(calls);
    for (const fn of set) {
      await Promise.resolve(fn()).catch(() => {});
    }
  }
  try {
    calls.voip?.dispose?.();
  } catch {}
  try {
    calls.detach?.();
  } catch {}
}
