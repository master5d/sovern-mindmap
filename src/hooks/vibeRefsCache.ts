// Центры мудборда для выпадающего меню вайб-чека на ноде. Нужны каждой ноде, но читаются один раз на
// всех: общий кэш с TTL и общий полёт запроса. Грузятся лениво (по наведению на меню), а не на монтировании —
// на борде могут стоять десятки артефактов, и каждый не должен тянуть список сам.

export interface VibeRefOption {
  ref: string;
  kind: 'cluster' | 'selection';
  label: string | null;
  size: number | null;
  radius_p90: number | null;
}
export interface VibeRefsResult { refs: VibeRefOption[]; reason?: string }

export const VIBE_REFS_TTL_MS = 30_000;

let cached: { at: number; value: VibeRefsResult } | null = null;
let inflight: Promise<VibeRefsResult> | null = null;

export function resetVibeRefsCache(): void {
  cached = null;
  inflight = null;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function parse(body: unknown): VibeRefsResult {
  if (!isObj(body) || !Array.isArray(body.refs)) throw new Error('unexpected /vibe-refs response');
  const refs: VibeRefOption[] = [];
  for (const r of body.refs) {
    if (!isObj(r) || typeof r.ref !== 'string' || !r.ref) continue;
    refs.push({
      ref: r.ref,
      kind: r.kind === 'selection' ? 'selection' : 'cluster',
      label: typeof r.label === 'string' ? r.label : null,
      size: typeof r.size === 'number' ? r.size : null,
      radius_p90: typeof r.radius_p90 === 'number' ? r.radius_p90 : null,
    });
  }
  return { refs, ...(typeof body.reason === 'string' ? { reason: body.reason } : {}) };
}

export function loadVibeRefs(): Promise<VibeRefsResult> {
  if (cached && Date.now() - cached.at < VIBE_REFS_TTL_MS) return Promise.resolve(cached.value);
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const res = await fetch('/api/artifacts/vibe-refs');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const value = parse(await res.json());
      cached = { at: Date.now(), value };
      return value;
    } finally {
      inflight = null; // сбой не кэшируется: следующий вызов попробует снова
    }
  })();
  return inflight;
}
