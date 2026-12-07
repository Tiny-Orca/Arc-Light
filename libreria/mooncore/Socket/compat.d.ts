export interface SocketCheck {
    /** True when nothing required is missing. */
    ok: boolean;
    /** Required members this socket does not have. */
    missing: string[];
    /** Optional members this socket does not have. */
    optionalMissing: string[];
}

/** Your own versions of socket functions a Baileys build names differently. */
export interface SocketAdapters {
    sendNode?(node: any): Promise<void> | void;
    assertSessions?(jids: string[], force?: boolean): Promise<unknown>;
    getUSyncDevices?(jids: string[], useCache: boolean, ignoreZeroDevices: boolean): Promise<any[]>;
    encryptMessage?(input: { jid: string; data: Uint8Array }): Promise<{ type: string; ciphertext: Uint8Array }>;
    decryptMessage?(input: { jid: string; type: string; ciphertext: Uint8Array }): Promise<Uint8Array>;
}

export declare function adaptSocket<T extends object>(sock: T, adapters?: SocketAdapters): T;
export declare function checkSocket(sock: unknown, adapters?: SocketAdapters): SocketCheck;
