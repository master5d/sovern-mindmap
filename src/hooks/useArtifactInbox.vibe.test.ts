import { describe, it, expect, beforeEach } from 'vitest';
import { useWorkflowStore } from '../store/useWorkflowStore';
import { ingestArtifacts } from './useArtifactInbox';

// Вайб-чек приходит ПОЗЖЕ самой ноды (скриншот снимают после того, как артефакт уже на канвасе),
// а опрос каждые 2 с создаёт только новые ноды — поэтому vibe надо донести до существующей.
const vibe = (verdict: 'inside' | 'edge' | 'outside' = 'inside', ts = '2026-10-30T20:00:00.000Z') =>
  ({ ts, verdict, dist: 0.18, radius_p90: 0.22, ref: 'c1', view: 'both' });
const entry = (id: string, v?: ReturnType<typeof vibe>) =>
  ({ id, ts: '2026-07-07', code: 'const App=()=>null;', name: id, ...(v ? { vibe: v } : {}) });
const nodeOf = (id: string) => useWorkflowStore.getState().nodes.find((n) => (n.data as any).artifactId === id);
const past = () => (useWorkflowStore as any).temporal.getState().pastStates.length;

describe('ingestArtifacts: vibe', () => {
  beforeEach(() => useWorkflowStore.getState().setNodes([]));

  it('a new node carries the vibe it arrived with', () => {
    ingestArtifacts([entry('a1', vibe('edge'))]);
    expect((nodeOf('a1')?.data as any).vibe).toEqual(vibe('edge'));
  });

  it('a node without a vibe has no vibe key', () => {
    ingestArtifacts([entry('a1')]);
    expect(nodeOf('a1')?.data).not.toHaveProperty('vibe');
  });

  it('a later poll delivers the vibe to the node that already exists', () => {
    ingestArtifacts([entry('a1')]);
    ingestArtifacts([entry('a1', vibe('outside'))]);
    expect(useWorkflowStore.getState().nodes.filter((n) => (n.data as any).artifactId === 'a1')).toHaveLength(1);
    expect((nodeOf('a1')?.data as any).vibe).toEqual(vibe('outside'));
  });

  it('a newer vibe replaces the older one', () => {
    ingestArtifacts([entry('a1', vibe('outside', '2026-10-30T20:00:00.000Z'))]);
    ingestArtifacts([entry('a1', vibe('inside', '2026-10-30T20:05:00.000Z'))]);
    expect((nodeOf('a1')?.data as any).vibe).toMatchObject({ verdict: 'inside', ts: '2026-10-30T20:05:00.000Z' });
  });

  it('an unchanged vibe does not touch the store on the next poll (no 2-second churn)', () => {
    ingestArtifacts([entry('a1', vibe())]);
    const before = useWorkflowStore.getState().nodes;
    ingestArtifacts([entry('a1', vibe())]);
    expect(useWorkflowStore.getState().nodes).toBe(before); // та же ссылка: setNodes не звали
  });

  it('delivering a vibe does not pollute undo history', () => {
    ingestArtifacts([entry('a1')]);
    // История по умолчанию на паузе (включается в режиме правки): без resume() withoutHistory
    // ничего не меняет, и тест проходил бы вхолостую.
    const temporal = (useWorkflowStore as any).temporal.getState();
    temporal.resume();
    try {
      const n = past();
      ingestArtifacts([entry('a1', vibe())]);
      expect(past()).toBe(n);
    } finally {
      temporal.pause();
    }
  });

  it('delivering a vibe never rewrites the node status decided on the canvas', () => {
    ingestArtifacts([entry('a1')]);
    const nodes = useWorkflowStore.getState().nodes.map((x) => ({ ...x, data: { ...x.data, status: 'approved' } }));
    useWorkflowStore.getState().setNodes(nodes as any);
    ingestArtifacts([entry('a1', vibe())]); // сервер ещё мог не успеть записать решение
    expect((nodeOf('a1')?.data as any).status).toBe('approved');
  });

  it('a vibe and a brand-new artifact in the same poll both land (no stale-snapshot overwrite)', () => {
    ingestArtifacts([entry('old')]);
    ingestArtifacts([entry('old', vibe('edge')), entry('fresh')]);
    expect((nodeOf('old')?.data as any).vibe).toMatchObject({ verdict: 'edge' });
    expect(nodeOf('fresh')).toBeTruthy();
  });

  it('a poll without a vibe leaves an already delivered vibe in place', () => {
    ingestArtifacts([entry('a1', vibe())]);
    ingestArtifacts([entry('a1')]);
    expect((nodeOf('a1')?.data as any).vibe).toEqual(vibe());
  });
});
