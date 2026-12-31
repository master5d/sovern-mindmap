// Gateway base path. Dev: '/llm' is proxied to the API gateway by vite.config.ts.
export const GATEWAY_BASE = (import.meta.env.VITE_LLM_GATEWAY as string) ?? '/llm';
export const MODEL = (import.meta.env.VITE_LLM_MODEL as string) ?? 'fast-pool';
