import { describe, it, expect, beforeEach } from 'vitest';
import { mkdtempSync, appendFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

describe('artifactInbox', () => {
  beforeEach(() => { process.env.SOVERN_ARTIFACT_DIR = mkdtempSync(join(tmpdir(), 'sovern-inbox-')); });

  it('append+read roundtrip', async () => {
    const { appendArtifact, readArtifacts } = await import('./artifactInbox');
    const e = appendArtifact({ code: 'const App=()=>null;', name: 'V1', variant_group: 'dash' });
    expect(e.id).toMatch(/[0-9a-f-]{36}/);
    expect(readArtifacts()).toEqual([expect.objectContaining({ code: 'const App=()=>null;', variant_group: 'dash' })]);
  });

  it('read on missing file -> []', async () => {
    const { readArtifacts } = await import('./artifactInbox');
    expect(readArtifacts()).toEqual([]);
  });

  it('skips corrupt lines', async () => {
    const { appendArtifact, readArtifacts } = await import('./artifactInbox');
    const dir = process.env.SOVERN_ARTIFACT_DIR!;
    mkdirSync(dir, { recursive: true });
    appendFileSync(join(dir, 'artifact-inbox.jsonl'), 'not-json-garbage\n');
    appendArtifact({ code: 'const App=()=>null;', name: 'Valid' });
    const entries = readArtifacts();
    expect(entries).toHaveLength(1);
    expect(entries[0].name).toBe('Valid');
  });

  it('decisions roundtrip', async () => {
    const { appendDecision, readDecisions } = await import('./artifactInbox');
    const d = appendDecision({ artifactId: 'abc-123', decision: 'approved', name: 'V1', reason: 'Looks good' });
    expect(d.id).toMatch(/[0-9a-f-]{36}/);
    expect(readDecisions()).toEqual([expect.objectContaining({ artifactId: 'abc-123', decision: 'approved', reason: 'Looks good' })]);
  });

  it('decisions without reason omit the optional field', async () => {
    const { appendDecision, readDecisions } = await import('./artifactInbox');
    appendDecision({ artifactId: 'abc-123', decision: 'rejected' });
    expect(readDecisions()[0]).not.toHaveProperty('reason');
  });

  it('reads legacy decisions without reason', async () => {
    const { appendArtifact, readArtifactsWithDecisions } = await import('./artifactInbox');
    const a = appendArtifact({ code: 'const App=()=>null;', name: 'Legacy' });
    const dir = process.env.SOVERN_ARTIFACT_DIR!;
    appendFileSync(join(dir, 'artifact-decisions.jsonl'), JSON.stringify({
      id: 'legacy-decision',
      ts: new Date().toISOString(),
      artifactId: a.id,
      decision: 'approved',
    }) + '\n');
    const row = readArtifactsWithDecisions()[0];
    expect(row.decision).toBe('approved');
    expect(row).not.toHaveProperty('reason');
  });

  it('readArtifactsWithDecisions: undecided artifact has no decision field', async () => {
    const { appendArtifact, readArtifactsWithDecisions } = await import('./artifactInbox');
    const a = appendArtifact({ code: 'const App=()=>null;', name: 'Pending' });
    const rows = readArtifactsWithDecisions();
    expect(rows).toEqual([expect.objectContaining({ id: a.id, name: 'Pending' })]);
    expect(rows[0].decision).toBeUndefined();
  });

  it('readArtifactsWithDecisions: decided artifact carries decision + exportedTo', async () => {
    const { appendArtifact, appendDecision, readArtifactsWithDecisions } = await import('./artifactInbox');
    const a = appendArtifact({ code: 'const App=()=>null;', name: 'Approved' });
    appendDecision({ artifactId: a.id, decision: 'approved', name: 'Approved', exportedTo: '/tmp/foo.tsx' });
    const rows = readArtifactsWithDecisions();
    expect(rows).toEqual([
      expect.objectContaining({ id: a.id, decision: 'approved', exportedTo: '/tmp/foo.tsx' }),
    ]);
  });

  it('readArtifactsWithDecisions: last decision write wins for a given artifact', async () => {
    const { appendArtifact, appendDecision, readArtifactsWithDecisions } = await import('./artifactInbox');
    const a = appendArtifact({ code: 'const App=()=>null;', name: 'Flippy' });
    appendDecision({ artifactId: a.id, decision: 'rejected', name: 'Flippy' });
    appendDecision({ artifactId: a.id, decision: 'approved', name: 'Flippy' });
    const rows = readArtifactsWithDecisions();
    expect(rows[0].decision).toBe('approved');
  });

  it('readArtifactsWithDecisions: latest decision carries its reason', async () => {
    const { appendArtifact, appendDecision, readArtifactsWithDecisions } = await import('./artifactInbox');
    const a = appendArtifact({ code: 'const App=()=>null;', name: 'Reasoned' });
    appendDecision({ artifactId: a.id, decision: 'rejected', reason: 'First reason' });
    appendDecision({ artifactId: a.id, decision: 'approved', reason: 'Latest reason' });
    expect(readArtifactsWithDecisions()[0]).toEqual(expect.objectContaining({ reason: 'Latest reason' }));
  });

  it('tombstone: latest deleted hides the artifact from the feed', async () => {
    const { appendArtifact, appendDecision, readArtifactsWithDecisions } = await import('./artifactInbox');
    const a = appendArtifact({ code: 'const App=()=>null;', name: 'Doomed', variant_group: 'g1' });
    const b = appendArtifact({ code: 'const App=()=>null;', name: 'Alive' });
    appendDecision({ artifactId: a.id, decision: 'deleted', variant_group: 'g1' });
    const rows = readArtifactsWithDecisions();
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(b.id);
  });

  it('tombstone: approved AFTER deleted resurrects (latest-wins)', async () => {
    const { appendArtifact, appendDecision, readArtifactsWithDecisions } = await import('./artifactInbox');
    const a = appendArtifact({ code: 'const App=()=>null;', name: 'Undone' });
    appendDecision({ artifactId: a.id, decision: 'deleted' });
    appendDecision({ artifactId: a.id, decision: 'approved' });
    const rows = readArtifactsWithDecisions();
    expect(rows).toHaveLength(1);
    expect(rows[0].decision).toBe('approved');
  });

  it('tombstone: deleted AFTER approved hides despite earlier exportedTo', async () => {
    const { appendArtifact, appendDecision, readArtifactsWithDecisions } = await import('./artifactInbox');
    const a = appendArtifact({ code: 'const App=()=>null;', name: 'Exported' });
    appendDecision({ artifactId: a.id, decision: 'approved', exportedTo: 'C:/workspace/x/design/drafts/v.tsx' });
    appendDecision({ artifactId: a.id, decision: 'deleted' });
    expect(readArtifactsWithDecisions()).toHaveLength(0);
  });
});
