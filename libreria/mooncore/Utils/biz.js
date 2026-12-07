// Made by Rabbit Xmd · Mr Rabbit. Don't claim this code.
//
// The `biz` binary node WhatsApp wants next to a button, list or template message. Without it the
// message arrives as "this message is not supported".

import { randomBytes } from 'node:crypto';

const FLOWS_WITH_OWN_NAME = new Set([
    'mpm',
    'cta_catalog',
    'send_location',
    'call_permission_request',
    'wa_payment_transaction_details',
    'automated_greeting_message_view_catalog'
]);
const NATIVE_FLOW_ATTRIBUTE = { type: 'native_flow', v: '1' };
const MIXED_NATIVE_FLOW = {
    tag: 'interactive',
    attrs: NATIVE_FLOW_ATTRIBUTE,
    content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }]
};
const LIST_TYPE = { tag: 'list', attrs: { v: '2', type: 'product_list' } };

/** True when the message needs a biz node. */
export const needsBizNode = (message) =>
    !!(
        message?.buttonsMessage ||
        message?.listMessage ||
        message?.templateMessage ||
        (message?.interactiveMessage &&
            (message.interactiveMessage.nativeFlowMessage ||
                message.interactiveMessage.carouselMessage?.cards?.some((card) => card?.nativeFlowMessage)))
    );

/** Builds the biz node for a message. `message` is the plain message object (not wrapped). */
export const getBizNode = (message) => {
    const flow = message.interactiveMessage?.nativeFlowMessage;
    const first = flow?.buttons?.[0]?.name;
    const quality = {
        tag: 'quality_control',
        attrs: { decision_id: randomBytes(20).toString('hex'), source_type: 'third_party' },
        content: [{ tag: 'decision_source', attrs: { value: 'df' } }]
    };
    const attrs = {
        actual_actors: '2',
        host_storage: '2',
        privacy_mode_ts: `${(Date.now() / 1000) | 0}`
    };
    if (first === 'review_and_pay' || first === 'payment_info') {
        attrs.native_flow_name = first === 'review_and_pay' ? 'order_details' : first;
        return { tag: 'biz', attrs, content: [quality] };
    }
    if (first && FLOWS_WITH_OWN_NAME.has(first)) {
        return {
            tag: 'biz',
            attrs,
            content: [
                { tag: 'interactive', attrs: NATIVE_FLOW_ATTRIBUTE, content: [{ tag: 'native_flow', attrs: { v: '2', name: first } }] },
                quality
            ]
        };
    }
    const carousel = message.interactiveMessage?.carouselMessage?.cards?.some((card) => card?.nativeFlowMessage);
    if (flow || carousel || message.buttonsMessage || message.templateMessage) {
        return { tag: 'biz', attrs, content: [MIXED_NATIVE_FLOW, quality] };
    }
    if (message.listMessage) return { tag: 'biz', attrs, content: [LIST_TYPE, quality] };
    return { tag: 'biz', attrs, content: [quality] };
};
