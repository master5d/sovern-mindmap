import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isVibeRef, vibeConfig, type VibeConfig } from './vibeCheck.js';

export interface VibeRef {
  ref: string;
  kind: 'cluster' | 'selection';
  label: string | null;
  size: number | null;
  radius_p90: number | null;
}
export interface VibeRefList { refs: VibeRef[]; reason?: string }

const LABEL_MAX = 80;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, LABEL_MAX) : null);

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return undefined;
  }
}

export function listVibeRefs(indexDir: string): VibeRefList {
  const cpath = join(indexDir, 'centroids.json');
  if (!existsSync(cpath)) return { refs: [], reason: 'mood index not found' };
  const c = readJson(cpath);
  if (!isObj(c) || !isObj(c.refs)) return { refs: [], reason: 'mood index is unreadable' };
  const radii = isObj(c.radius_p90) ? c.radius_p90 : {};

  const meta = new Map<string, { label: string | null; size: number | null }>();
  const cl = readJson(join(indexDir, 'clusters.json'));
  if (isObj(cl) && Array.isArray(cl.clusters)) {
    for (const k of cl.clusters) {
      if (isObj(k) && typeof k.centroid_ref === 'string') meta.set(k.centroid_ref, { label: text(k.label), size: num(k.size) });
    }
  }

  const refs: VibeRef[] = Object.keys(c.refs)
    .filter(isVibeRef)
    .map((ref) => ({
      ref,
      kind: ref.startsWith('sel-') ? ('selection' as const) : ('cluster' as const),
      label: meta.get(ref)?.label ?? null,
      size: meta.get(ref)?.size ?? null,
      radius_p90: num(radii[ref]),
    }));
  refs.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'cluster' ? -1 : 1;
    if (a.kind === 'cluster') return Number(a.ref.slice(1)) - Number(b.ref.slice(1));
    return a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0;
  });
  return { refs };
}

export function handleVibeRefsRequest(cfg: VibeConfig = vibeConfig()): { status: number; body: Record<string, unknown> } {
  return { status: 200, body: { ok: true, ...listVibeRefs(cfg.index) } };
}
