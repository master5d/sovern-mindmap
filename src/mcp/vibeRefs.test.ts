import { describe, it, expect, beforeEach } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { VibeConfig } from './vibeCheck';

describe('vibeRefs', () => {
  let idx: string;
  const put = (name: string, obj: unknown) => writeFileSync(join(idx, name), typeof obj === 'string' ? obj : JSON.stringify(obj), 'utf8');

  beforeEach(() => {
    idx = mkdtempSync(join(tmpdir(), 'sovern-moodidx-'));
  });

  const centroids = (refs: Record<string, number>, radius: Record<string, number>) =>
    ({ schema: 'mood-centroids/1', view: 'both', refs, radius_p90: radius });
  const clusters = (cs: unknown[]) => ({ schema: 'mood-clusters/1', k: cs.length, view: 'both', clusters: cs });

  it('lists clusters (with label, size, radius) before selections, sorted, without member shas', async () => {
    const { listVibeRefs } = await import('./vibeRefs');
    put('centroids.json', centroids({ c1: 1, c0: 0, 'sel-1a2b3c4d5e6f': 2 }, { c0: 0.5, c1: 0.4, 'sel-1a2b3c4d5e6f': 0.3 }));
    put('clusters.json', clusters([
      { id: 0, size: 135, centroid_ref: 'c0', radius_p90: 0.5, label: 'Путешествие', phrase: 'Откройте', members: ['a'.repeat(64)], exemplars: ['b'.repeat(64)] },
      { id: 1, size: 143, centroid_ref: 'c1', radius_p90: 0.4, label: 'Ментальная помощь', members: ['c'.repeat(64)] },
    ]));
    const r = listVibeRefs(idx);
    expect(r.reason).toBeUndefined();
    expect(r.refs).toEqual([
      { ref: 'c0', kind: 'cluster', label: 'Путешествие', size: 135, radius_p90: 0.5 },
      { ref: 'c1', kind: 'cluster', label: 'Ментальная помощь', size: 143, radius_p90: 0.4 },
      { ref: 'sel-1a2b3c4d5e6f', kind: 'selection', label: null, size: null, radius_p90: 0.3 },
    ]);
    expect(JSON.stringify(r)).not.toMatch(/[0-9a-f]{64}/);
  });

  it('works without clusters.json: labels and sizes are null', async () => {
    const { listVibeRefs } = await import('./vibeRefs');
    put('centroids.json', centroids({ c0: 0 }, { c0: 0.5 }));
    expect(listVibeRefs(idx).refs).toEqual([{ ref: 'c0', kind: 'cluster', label: null, size: null, radius_p90: 0.5 }]);
  });

  it.each([
    ['a directory that does not exist', () => join(idx, 'nope')],
    ['a directory without centroids.json', () => idx],
  ])('reports %s as an empty list with a reason, not an exception', async (_n, dir) => {
    const { listVibeRefs } = await import('./vibeRefs');
    const r = listVibeRefs(dir());
    expect(r.refs).toEqual([]);
    expect(r.reason).toMatch(/not found/);
  });

  it.each(['{broken', '[]', '"x"', '{"refs": 5}', '{"refs": {"c0": 0}, "radius_p90": 3}'])(
    'survives an unreadable centroids.json (%s): empty list with a reason or a null radius, never a throw', async (text) => {
      const { listVibeRefs } = await import('./vibeRefs');
      put('centroids.json', text);
      const r = listVibeRefs(idx);
      if (r.refs.length) expect(r.refs[0].radius_p90).toBeNull();
      else expect(r.reason).toMatch(/unreadable/);
    });

  it('drops refs the vibe endpoint would refuse, and non-finite or non-string values', async () => {
    const { listVibeRefs } = await import('./vibeRefs');
    put('centroids.json', centroids({ c0: 0, '--index': 1, 'c1; rm -rf': 2, 'sel-': 3, 'sel-ok_1': 4 }, { c0: 'nope' as any, 'sel-ok_1': 0.2 }));
    put('clusters.json', clusters([{ id: 0, size: 'many', centroid_ref: 'c0', label: 42 }]));
    expect(listVibeRefs(idx).refs).toEqual([
      { ref: 'c0', kind: 'cluster', label: null, size: null, radius_p90: null },
      { ref: 'sel-ok_1', kind: 'selection', label: null, size: null, radius_p90: 0.2 },
    ]);
  });

  it('orders clusters by the number in the ref, not as text (c2 before c10)', async () => {
    const { listVibeRefs } = await import('./vibeRefs');
    put('centroids.json', centroids({ c10: 10, c2: 2, c1: 1 }, { c1: 0.1, c2: 0.2, c10: 0.3 }));
    expect(listVibeRefs(idx).refs.map((r) => r.ref)).toEqual(['c1', 'c2', 'c10']);
  });

  it('cuts overlong labels', async () => {
    const { listVibeRefs } = await import('./vibeRefs');
    put('centroids.json', centroids({ c0: 0 }, { c0: 0.5 }));
    put('clusters.json', clusters([{ id: 0, size: 1, centroid_ref: 'c0', label: 'x'.repeat(500) }]));
    expect(listVibeRefs(idx).refs[0].label!.length).toBeLessThanOrEqual(80);
  });

  it('serves the HTTP contract and does not reveal the index path', async () => {
    const { handleVibeRefsRequest } = await import('./vibeRefs');
    put('centroids.json', centroids({ c0: 0 }, { c0: 0.5 }));
    const cfg: VibeConfig = { python: 'p', script: 's', index: idx, fileRoot: 'C:/x', timeoutMs: 1 };
    const ok = handleVibeRefsRequest(cfg);
    expect(ok.status).toBe(200);
    expect((ok.body as any).refs).toHaveLength(1);
    const missing = handleVibeRefsRequest({ ...cfg, index: join(idx, 'gone') });
    expect(missing.status).toBe(200);
    expect(JSON.stringify(missing.body)).not.toContain('gone');
    expect((missing.body as any).reason).toMatch(/not found/);
  });
});
