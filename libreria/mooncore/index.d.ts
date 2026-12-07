import type { AttachCallsOptions, BaileysCalls } from './Calls/index.js';
import type { SocketAdapters, SocketCheck } from './Socket/compat.js';

export type { SocketAdapters, SocketCheck } from './Socket/compat.js';
export type { AttachCallsOptions, BaileysCalls, PinoLike, BaileysSocketLike, BaileysNode } from './Calls/index.js';

export interface MooncoreCallOptions extends AttachCallsOptions {
    /** Your own versions of socket functions that your Baileys build names differently. */
    adapters?: SocketAdapters;
}

export declare function checkSocket(sock: unknown, adapters?: SocketAdapters): SocketCheck;
export declare function attachCalls(sock: any, options?: MooncoreCallOptions): Promise<BaileysCalls>;
export declare function loadCalls(): Promise<typeof import('./Calls/index.js')>;

export interface VoiceAgentOptions {
    apiKey?: string;
    model?: string;
    voice?: string;
    instruction?: string;
    tools?: unknown[];
    greet?: string;
    maxCallMs?: number;
    silenceMs?: number;
    shouldAnswer?(call: any): boolean | Promise<boolean>;
    onTool?(name: string, args: Record<string, unknown>, call: any): unknown;
    onMessage?(info: { call: any; callerName?: string; message: string }): void | Promise<void>;
    onEnd?(info: { call: any; transcript: { who: 'caller' | 'assistant'; text: string }[]; messages: { callerName?: string; message: string }[]; reason: string }): void | Promise<void>;
    connect?: (options: any, handlers: any) => Promise<any>;
    logger?: any;
}
export interface VoiceAgent {
    sessions: Map<string, unknown>;
    stop(): void;
}
export declare function attachVoiceAgent(calls: BaileysCalls, options?: VoiceAgentOptions): Promise<VoiceAgent>;
export declare function loadAgent(): Promise<typeof import('./Agent/index.js')>;

export type NativeButton =
    | string
    | { id: string; text?: string; icon?: string }
    | { url: string; text?: string; useWebview?: boolean; icon?: string }
    | { copy: string; text?: string; icon?: string }
    | { call: string; text?: string; icon?: string }
    | { sections: ListSection[]; text?: string; icon?: string }
    | { name: string; params?: Record<string, unknown> | string };
export interface ListRow { id?: string; title: string; description?: string; header?: string }
export interface ListSection { title?: string; rows: (string | ListRow)[] }
export interface ButtonsOptions {
    text?: string;
    footer?: string;
    title?: string;
    subtitle?: string;
    buttons: NativeButton[];
    offer?: { text: string; url?: string; code?: string; expiresAt?: number };
    quoted?: any;
    mentions?: string[];
}
export interface ListOptions extends Omit<ButtonsOptions, 'buttons'> { button?: string; sections: ListSection[] }
export interface KitSendOptions { messageId?: string; additionalNodes?: any[]; [relayOption: string]: unknown }
export interface SentMessage { key: { remoteJid: string; fromMe: true; id: string }; message: any; messageTimestamp: number }
export interface ButtonReply { id?: string; text?: string; type: string; params?: Record<string, unknown> }
export interface KitSocket {
    sendButtons(jid: string, options: ButtonsOptions, sendOptions?: KitSendOptions): Promise<SentMessage>;
    sendQuickReplies(jid: string, text: string, replies: NativeButton[], options?: Omit<ButtonsOptions, 'text' | 'buttons'>, sendOptions?: KitSendOptions): Promise<SentMessage>;
    sendList(jid: string, options: ListOptions, sendOptions?: KitSendOptions): Promise<SentMessage>;
    sendInteractiveButtons: KitSocket['sendButtons'];
}
export interface Kit {
    features: { buttons: boolean; list: boolean };
    added: string[];
    getButtonReply(message: any): ButtonReply | null;
    detach(): void;
}
export declare function attachKit(sock: any, options?: { override?: boolean; logger?: any }): Kit;
export declare function buildButtons(options: ButtonsOptions): { message: any; problems: string[] };
export declare function buildList(options: ListOptions): { message: any; problems: string[] };
export declare function checkButtons(buttons: { name?: string }[]): { ok: boolean; limit: number; problems: string[] };
export declare function toNativeButton(button: NativeButton): { name: string; buttonParamsJson: string };
export declare function getButtonReply(message: any): ButtonReply | null;
export declare function getBizNode(message: any): { tag: string; attrs: Record<string, string>; content?: any[] };
export declare function needsBizNode(message: any): boolean;
