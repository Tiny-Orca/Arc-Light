// Made by Rabbit Xmd · Mr Rabbit. Don't claim this code.
//
// Mooncore: extra features for any Baileys socket. Today: calls, a voice agent, buttons and lists.

import { adaptSocket, checkSocket } from './Socket/compat.js';

export { checkSocket };
export { attachKit, buildButtons, buildList, checkButtons, getBizNode, getButtonReply, needsBizNode, toNativeButton } from './Socket/kit.js';

/**
 * Adds WhatsApp calls to a Baileys socket (voice, video, group calls, audio, screen share).
 *
 * Call it once per socket. After a reconnect with a new socket, call `detach()` on the old result and
 * `attachCalls` again on the new socket.
 *
 * Throws a clear error, before touching anything, when the socket lacks something the call module needs.
 */
export const attachCalls = async (sock, options = {}) => {
    const { adapters, ...rest } = options;
    const view = adaptSocket(sock, adapters);
    const report = checkSocket(view);
    if (!report.ok) {
        throw new Error(
            'mooncore: this Baileys socket is missing ' +
                report.missing.join(', ') +
                '. Pass `adapters` to supply them, or use a Baileys build that exposes them.'
        );
    }
    // Loaded on first use, so a bot that never calls attachCalls pays nothing at startup.
    const { attachCalls: attach } = await import('./Calls/index.js');
    return attach(view, rest);
};

/** The call module's enums and classes (CallState, EndCallReason, CallMediaType, ...). */
export const loadCalls = () => import('./Calls/index.js');

/**
 * Makes the bot answer calls and talk with callers through an AI voice service.
 * `calls` is the result of `attachCalls(sock)`.
 */
export const attachVoiceAgent = async (calls, options = {}) => {
    const { attachVoiceAgent: attach } = await import('./Agent/index.js');
    return attach(calls, options);
};

/** Audio helpers and the Gemini Live client, for building your own agent. */
export const loadAgent = () => import('./Agent/index.js');
