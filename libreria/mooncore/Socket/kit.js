// Made by Rabbit Xmd · Mr Rabbit. Don't claim this code.
//
// Mooncore kit: extra message features for any Baileys socket. Today: buttons and lists.

import { randomBytes } from 'node:crypto';
import { getBizNode, needsBizNode } from '../Utils/biz.js';
import { buildButtons, buildList, getButtonReply, messageContext } from '../Utils/buttons.js';

export { getBizNode, needsBizNode } from '../Utils/biz.js';
export { buildButtons, buildList, checkButtons, getButtonReply, toNativeButton, BUTTON_LIMIT, WEB_SUPPORTED_FLOWS } from '../Utils/buttons.js';

const newMessageId = () => '3EB0' + randomBytes(18).toString('hex').toUpperCase();

/** Sends a plain message object with the biz node it needs. Returns { key, message, messageTimestamp }. */
export const relay = async (sock, jid, message, { messageId, additionalNodes = [], relayOptions = {}, problems = [], logger } = {}) => {
    if (typeof sock?.relayMessage !== 'function') throw new Error('mooncore: this socket has no relayMessage');
    if (problems.length) logger?.warn?.({ problems }, 'mooncore: these buttons break the client rules, the message may show as unsupported');
    const id = messageId || newMessageId();
    const full = { messageContextInfo: messageContext(jid), ...message };
    const nodes = [...additionalNodes];
    // A caller (or a Baileys build) that already supplies a biz node is left alone, so it never doubles.
    if (needsBizNode(message) && !nodes.some((n) => n.tag === 'biz')) nodes.push(getBizNode(message));
    await sock.relayMessage(jid, full, { ...relayOptions, messageId: id, additionalNodes: nodes });
    return { key: { remoteJid: jid, fromMe: true, id }, message: full, messageTimestamp: Math.floor(Date.now() / 1000) };
};

const NAMES = ['sendButtons', 'sendQuickReplies', 'sendList', 'sendInteractiveButtons'];

/**
 * Adds sendButtons, sendQuickReplies and sendList to a socket.
 * A name the socket already has is left alone unless `override: true`.
 * Returns { features, detach }.
 */
export const attachKit = (sock, options = {}) => {
    if (!sock || typeof sock !== 'object') throw new TypeError('attachKit needs a Baileys socket');
    const { override = false, logger } = options;
    const send = (jid, built, sendOptions = {}) => {
        const { messageId, additionalNodes, ...relayOptions } = sendOptions;
        return relay(sock, jid, built.message, { messageId, additionalNodes, relayOptions, problems: built.problems, logger });
    };
    const api = {
        /** await sock.sendButtons(jid, { text, footer, buttons: [{ id, text }, { url, text }, ...] }) */
        sendButtons: (jid, opts, sendOptions) => send(jid, buildButtons(opts), sendOptions),
        /** await sock.sendQuickReplies(jid, 'Pick one', ['Yes', 'No']) */
        sendQuickReplies: (jid, text, replies, opts = {}, sendOptions) => send(jid, buildButtons({ ...opts, text, buttons: replies }), sendOptions),
        /** await sock.sendList(jid, { text, button: 'Menu', sections: [{ title, rows: [...] }] }) */
        sendList: (jid, opts, sendOptions) => send(jid, buildList(opts), sendOptions)
    };
    api.sendInteractiveButtons = api.sendButtons;
    const added = [];
    for (const name of NAMES) {
        if (override || sock[name] === undefined) {
            sock[name] = api[name];
            added.push(name);
        }
    }
    return {
        features: { buttons: typeof sock.relayMessage === 'function', list: typeof sock.relayMessage === 'function' },
        added,
        getButtonReply,
        detach: () => { for (const name of added) if (sock[name] === api[name]) delete sock[name]; }
    };
};
