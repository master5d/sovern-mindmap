import { describe, it, expect, beforeEach } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

describe('artifact vibe ledger', () => {
  beforeEach(() => { process.env.SOVERN_ARTIFACT_DIR = mkdtempSync(join(tmpdir(), 'sovern-vibe-')); });

  const result = { verdict: 'inside' as const, dist: 0.18, radius_p90: 0.22, ref: 'c1', view: 'both' };

  it('append+read roundtrip', async () => {
    const { appendVibe, readVibes } = await import('./artifactInbox');
    const v = appendVibe({ artifactId: 'a1', file: 'C:/workspace/shot.png', ...result });
    expect(v.id).toMatch(/[0-9a-f-]{36}/);
    expect(readVibes()).toEqual([expect.objectContaining({ artifactId: 'a1', verdict: 'inside', ref: 'c1' })]);
  });

  it('read on a missing ledger is empty', async () => {
    const { readVibes } = await import('./artifactInbox');
    expect(readVibes()).toEqual([]);
  });

  it('the feed carries the latest vibe per artifact, without the screenshot path', async () => {
    const { appendArtifact, appendVibe, readArtifactsWithDecisions } = await import('./artifactInbox');
    const a = appendArtifact({ code: 'const App=()=>null;', name: 'V1' });
    appendVibe({ artifactId: a.id, file: 'C:/workspace/old.png', ...result, verdict: 'outside', dist: 0.9 });
    appendVibe({ artifactId: a.id, file: 'C:/workspace/new.png', ...result });
    const [row] = readArtifactsWithDecisions();
    expect(row.vibe).toEqual(expect.objectContaining({ verdict: 'inside', dist: 0.18, radius_p90: 0.22, ref: 'c1', view: 'both' }));
    expect(row.vibe).not.toHaveProperty('file');
    expect(JSON.stringify(row)).not.toContain('new.png');
  });

  it('an artifact without a vibe has no vibe key', async () => {
    const { appendArtifact, readArtifactsWithDecisions } = await import('./artifactInbox');
    appendArtifact({ code: 'const App=()=>null;' });
    expect(readArtifactsWithDecisions()[0]).not.toHaveProperty('vibe');
  });

  it('a vibe never touches the decision: a pending artifact stays pending', async () => {
    const { appendArtifact, appendVibe, readArtifactsWithDecisions, readDecisions } = await import('./artifactInbox');
    const a = appendArtifact({ code: 'const App=()=>null;' });
    appendVibe({ artifactId: a.id, file: 'C:/workspace/s.png', ...result, verdict: 'outside' });
    expect(readArtifactsWithDecisions()[0]).not.toHaveProperty('decision');
    expect(readDecisions()).toEqual([]);
  });

  it('a vibe for an unknown artifact does not appear in the feed', async () => {
    const { appendVibe, readArtifactsWithDecisions } = await import('./artifactInbox');
    appendVibe({ artifactId: 'ghost', file: 'C:/workspace/s.png', ...result });
    expect(readArtifactsWithDecisions()).toEqual([]);
  });

  it('a tombstoned artifact stays out of the feed even with a vibe', async () => {
    const { appendArtifact, appendDecision, appendVibe, readArtifactsWithDecisions } = await import('./artifactInbox');
    const a = appendArtifact({ code: 'const App=()=>null;' });
    appendVibe({ artifactId: a.id, file: 'C:/workspace/s.png', ...result });
    appendDecision({ artifactId: a.id, decision: 'deleted' });
    expect(readArtifactsWithDecisions()).toEqual([]);
  });
});
