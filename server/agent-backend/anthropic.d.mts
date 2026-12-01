export declare const isAnthropicUrl: (raw: unknown) => boolean;
export declare const fetchLlm: (transport: typeof fetch, resource: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
