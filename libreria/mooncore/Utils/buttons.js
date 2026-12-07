// Made by Rabbit Xmd · Mr Rabbit. Don't claim this code.
//
// Builds button and list messages (WhatsApp "native flow") and reads the reply a user taps.
// Pure functions: nothing here touches a socket.

import { randomBytes } from 'node:crypto';

/** What WhatsApp Web and iOS can draw. Other flows only show on Android. */
export const WEB_SUPPORTED_FLOWS = Object.freeze([
    'quick_reply', 'cta_call', 'cta_url', 'cta_catalog', 'catalog_message', 'cta_copy', 'galaxy_message',
    'order_status', 'payment_reminder', 'booking_confirmation', 'payment_request', 'api_signup',
    'inapp_signup', 'cta_app', 'form_message'
]);
export const BUTTON_LIMIT = Object.freeze({ quickReply: 10, other: 3 });

const isQuick = (b) => b?.name === 'quick_reply';

/**
 * Turns the short forms into native flow buttons.
 *   { id, text }          quick reply
 *   { url, text }         open a link
 *   { copy, text }        copy a code
 *   { call, text }        call a number
 *   { sections, text }    open a list (single select)
 *   { name, params }      any other native flow, `params` is an object or a JSON string
 * A string becomes a quick reply whose id is the string.
 */
export const toNativeButton = (button) => {
    if (typeof button === 'string') button = { id: button, text: button };
    if (!button || typeof button !== 'object') throw new TypeError('a button must be a string or an object');
    const text = button.text ?? button.displayText ?? button.buttonText;
    const icon = button.icon ? String(button.icon).toUpperCase() : undefined;
    const json = (name, params) => ({ name, buttonParamsJson: JSON.stringify(params) });
    if (button.id != null && button.name == null) return json('quick_reply', { display_text: text ?? 'Click', id: String(button.id), ...(icon ? { icon } : {}) });
    if (button.url) return json('cta_url', { display_text: text ?? 'Open', url: button.url, merchant_url: button.url, ...(button.useWebview != null ? { webview_interaction: !!button.useWebview } : {}), ...(icon ? { icon } : {}) });
    if (button.copy) return json('cta_copy', { display_text: text ?? 'Copy', copy_code: String(button.copy), ...(icon ? { icon } : {}) });
    if (button.call) return json('cta_call', { display_text: text ?? 'Call', phone_number: String(button.call), ...(icon ? { icon } : {}) });
    if (button.sections) return json('single_select', { title: text ?? 'Select', sections: button.sections, ...(icon ? { icon } : {}) });
    if (button.name) {
        const params = button.params ?? button.buttonParamsJson ?? button.paramsJson ?? {};
        return { name: button.name, buttonParamsJson: typeof params === 'string' ? params : JSON.stringify(params) };
    }
    throw new TypeError('a button needs one of id, url, copy, call, sections or name');
};

/**
 * Checks the rules the client enforces. A message that breaks them is drawn as "not supported".
 * Returns { ok, limit, problems }.
 */
export const checkButtons = (buttons) => {
    const list = Array.isArray(buttons) ? buttons : [];
    const problems = [];
    if (!list.length) return { ok: true, limit: BUTTON_LIMIT.other, problems };
    const firstQuick = isQuick(list[0]);
    const limit = firstQuick ? BUTTON_LIMIT.quickReply : BUTTON_LIMIT.other;
    if (list.length > limit) problems.push(`at most ${limit} buttons when the first one is ${firstQuick ? '' : 'not '}quick_reply, got ${list.length}`);
    for (const b of list.slice(1)) {
        if (isQuick(b) !== firstQuick) { problems.push('quick_reply buttons cannot be mixed with other types in one message'); break; }
    }
    const odd = [...new Set(list.map((b) => b.name).filter((n) => !WEB_SUPPORTED_FLOWS.includes(n) && n !== 'single_select'))];
    for (const n of odd) problems.push(`"${n}" is only drawn on Android`);
    return { ok: problems.length === 0, limit, problems };
};

const contextOf = ({ quoted, mentions }) => {
    const info = {};
    if (quoted?.key && quoted.message) {
        info.stanzaId = quoted.key.id;
        info.participant = quoted.key.participant || quoted.key.remoteJid;
        info.quotedMessage = quoted.message;
    }
    if (mentions?.length) info.mentionedJid = mentions;
    return Object.keys(info).length ? info : undefined;
};

/**
 * Builds a button message.
 *   text, footer, title (bold header line), subtitle,
 *   buttons: [...] (see toNativeButton),
 *   offer: { text, url, code, expiresAt }   optional "limited time offer" strip,
 *   quoted, mentions
 * Returns the message object and the problems found, it does not throw on rule breaks.
 */
export const buildButtons = (options = {}) => {
    const { text, footer, title, subtitle, buttons, offer, quoted, mentions } = options;
    if (!Array.isArray(buttons) || !buttons.length) throw new TypeError('buttons must be a non-empty array');
    if (text == null && title == null) throw new TypeError('text or title is required');
    const native = buttons.map(toNativeButton);
    const params = {};
    if (offer) {
        params.limited_time_offer = {
            text: offer.text,
            url: offer.url,
            copy_code: offer.code,
            expiration_time: offer.expiresAt
        };
    }
    const interactiveMessage = {
        body: { text: String(text ?? '') },
        nativeFlowMessage: { buttons: native, messageParamsJson: JSON.stringify(params), messageVersion: 1 }
    };
    if (title || subtitle) interactiveMessage.header = { title: title ? String(title) : undefined, subtitle: subtitle ? String(subtitle) : undefined, hasMediaAttachment: false };
    if (footer) interactiveMessage.footer = { text: String(footer) };
    const contextInfo = contextOf({ quoted, mentions });
    if (contextInfo) interactiveMessage.contextInfo = contextInfo;
    return { message: { interactiveMessage }, problems: checkButtons(native).problems };
};

/**
 * Builds a list: one button that opens a menu.
 *   text, footer, title, button (the opening button's label),
 *   sections: [{ title, rows: [{ id, title, description?, header? }] }]
 * Rows given as plain strings become { id: string, title: string }.
 */
export const buildList = (options = {}) => {
    const { button = 'Open', sections, ...rest } = options;
    if (!Array.isArray(sections) || !sections.length) throw new TypeError('sections must be a non-empty array');
    const clean = sections.map((s) => ({
        title: s.title ?? '',
        rows: (s.rows ?? []).map((r) => (typeof r === 'string' ? { id: r, title: r } : { id: String(r.id ?? r.rowId ?? r.title), title: String(r.title), ...(r.description ? { description: String(r.description) } : {}), ...(r.header ? { header: String(r.header) } : {}) }))
    }));
    if (clean.some((s) => !s.rows.length)) throw new TypeError('every section needs at least one row');
    return buildButtons({ ...rest, buttons: [{ sections: clean, text: button }] });
};

/** The envelope fields WhatsApp expects on an interactive message. */
export const messageContext = (jid) => {
    const oneToOne = typeof jid === 'string' && (jid.endsWith('@s.whatsapp.net') || jid.endsWith('@lid'));
    return {
        deviceListMetadata: oneToOne ? { recipientKeyHash: randomBytes(10), recipientTimestamp: Math.floor(Date.now() / 1000) } : {},
        deviceListMetadataVersion: 2,
        messageSecret: randomBytes(32)
    };
};

/**
 * Reads the reply to a button, list or quick reply from a received message.
 * Returns { id, text, type } or null. `message` is msg.message (or the whole msg).
 */
export const getButtonReply = (message) => {
    let m = message?.message ?? message;
    for (let i = 0; i < 4 && m; i++) {
        const inner = m.ephemeralMessage?.message ?? m.viewOnceMessage?.message ?? m.viewOnceMessageV2?.message ?? m.documentWithCaptionMessage?.message;
        if (!inner) break;
        m = inner;
    }
    if (!m) return null;
    const flow = m.interactiveResponseMessage?.nativeFlowResponseMessage;
    if (flow) {
        let data = {};
        try { data = JSON.parse(flow.paramsJson || '{}'); } catch { /* keep empty */ }
        const text = data.display_text ?? data.title ?? m.interactiveResponseMessage?.body?.text;
        return { id: data.id ?? data.selected_id ?? flow.name, text, type: flow.name === 'single_select' ? 'list' : flow.name, params: data };
    }
    if (m.buttonsResponseMessage) return { id: m.buttonsResponseMessage.selectedButtonId, text: m.buttonsResponseMessage.selectedDisplayText, type: 'buttons' };
    if (m.listResponseMessage) return { id: m.listResponseMessage.singleSelectReply?.selectedRowId, text: m.listResponseMessage.title, type: 'list' };
    if (m.templateButtonReplyMessage) return { id: m.templateButtonReplyMessage.selectedId, text: m.templateButtonReplyMessage.selectedDisplayText, type: 'template' };
    return null;
};
