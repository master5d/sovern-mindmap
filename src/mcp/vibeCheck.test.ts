import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { VibeConfig, VibeRunner } from './vibeCheck';

describe('vibeCheck', () => {
  let root: string;
  let shot: string;
  let cfg: VibeConfig;

  beforeEach(() => {
    process.env.SOVERN_ARTIFACT_DIR = mkdtempSync(join(tmpdir(), 'sovern-vibecheck-'));
    root = mkdtempSync(join(tmpdir(), 'sovern-shots-'));
    shot = join(root, 'node.png');
    writeFileSync(shot, 'png-bytes');
    cfg = { python: 'py-test', script: 'C:/x/taste_mood.py', index: 'C:/x/_derived/mood', fileRoot: root, timeoutMs: 1234 };
  });

  const ok = { dist: 0.18, radius_p90: 0.22, verdict: 'inside', ref: 'c1', view: 'both' };
  const runnerOf = (stdout: string): VibeRunner & ReturnType<typeof vi.fn> =>
    vi.fn(async () => ({ stdout, stderr: '' })) as any;

  async function seedArtifact() {
    const { appendArtifact } = await import('./artifactInbox');
    return appendArtifact({ code: 'const App=()=>null;', name: 'V1' });
  }

  it('runs taste_mood check --json with exact argv, no shell, and records the vibe', async () => {
    const { recordVibe } = await import('./vibeCheck');
    const { readVibes } = await import('./artifactInbox');
    const a = await seedArtifact();
    const runner = runnerOf(JSON.stringify(ok) + '\n');
    const v = await recordVibe({ artifactId: a.id, file: shot, ref: 'c1' }, cfg, runner);
    expect(runner).toHaveBeenCalledTimes(1);
    const [cmd, args, timeout] = runner.mock.calls[0];
    expect(cmd).toBe('py-test');
    expect(args.slice(0, 2)).toEqual(['C:/x/taste_mood.py', 'check']);
    expect(args).toEqual(expect.arrayContaining(['--index', 'C:/x/_derived/mood', '--ref', 'c1', '--json']));
    expect(args[args.indexOf('--file') + 1].toLowerCase()).toContain('node.png');
    expect(timeout).toBe(1234);
    expect(v).toEqual(expect.objectContaining({ artifactId: a.id, verdict: 'inside', dist: 0.18, radius_p90: 0.22 }));
    expect(readVibes()).toHaveLength(1);
  });

  it('parses the LAST non-empty stdout line, tolerating stray lines before it', async () => {
    const { recordVibe } = await import('./vibeCheck');
    const a = await seedArtifact();
    const v = await recordVibe({ artifactId: a.id, file: shot, ref: 'c1' }, cfg, runnerOf(`warn: slow disk\n${JSON.stringify(ok)}\n\n`));
    expect(v.verdict).toBe('inside');
  });

  it.each(['', '--index', '-x', 'c1; rm', '../x', 'C1', 'c', 'sel-', 'sel-a b', 'c1\n--json'])(
    'rejects a malformed ref %j before running anything', async (ref) => {
      const { recordVibe, VibeError } = await import('./vibeCheck');
      const a = await seedArtifact();
      const runner = runnerOf(JSON.stringify(ok));
      await expect(recordVibe({ artifactId: a.id, file: shot, ref }, cfg, runner)).rejects.toMatchObject({ status: 400 });
      await expect(recordVibe({ artifactId: a.id, file: shot, ref }, cfg, runner)).rejects.toBeInstanceOf(VibeError);
      expect(runner).not.toHaveBeenCalled();
    });

  it.each(['c0', 'c12', 'sel-1a2b3c', 'sel-mood_round-2'])('accepts the ref %j', async (ref) => {
    const { recordVibe } = await import('./vibeCheck');
    const a = await seedArtifact();
    await expect(recordVibe({ artifactId: a.id, file: shot, ref }, cfg, runnerOf(JSON.stringify({ ...ok, ref })))).resolves.toBeTruthy();
  });

  it('refuses a screenshot outside the allowed root, without running Python', async () => {
    const { recordVibe } = await import('./vibeCheck');
    const a = await seedArtifact();
    const outside = join(mkdtempSync(join(tmpdir(), 'sovern-elsewhere-')), 'secret.png');
    writeFileSync(outside, 'x');
    const runner = runnerOf(JSON.stringify(ok));
    await expect(recordVibe({ artifactId: a.id, file: outside, ref: 'c1' }, cfg, runner))
      .rejects.toMatchObject({ status: 400, message: expect.stringContaining('must resolve under') });
    expect(runner).not.toHaveBeenCalled();
  });

  it('refuses a non-image extension and a missing file', async () => {
    const { recordVibe } = await import('./vibeCheck');
    const a = await seedArtifact();
    const txt = join(root, 'notes.txt');
    writeFileSync(txt, 'x');
    const runner = runnerOf(JSON.stringify(ok));
    await expect(recordVibe({ artifactId: a.id, file: txt, ref: 'c1' }, cfg, runner)).rejects.toMatchObject({ status: 400 });
    await expect(recordVibe({ artifactId: a.id, file: join(root, 'nope.png'), ref: 'c1' }, cfg, runner)).rejects.toMatchObject({ status: 400 });
    expect(runner).not.toHaveBeenCalled();
  });

  it('refuses an unknown artifact with 404 and writes nothing', async () => {
    const { recordVibe } = await import('./vibeCheck');
    const { readVibes } = await import('./artifactInbox');
    const runner = runnerOf(JSON.stringify(ok));
    await expect(recordVibe({ artifactId: 'ghost', file: shot, ref: 'c1' }, cfg, runner)).rejects.toMatchObject({ status: 404 });
    expect(runner).not.toHaveBeenCalled();
    expect(readVibes()).toEqual([]);
  });

  it('turns a failing check into 502 carrying the CLI message, and writes nothing', async () => {
    const { recordVibe } = await import('./vibeCheck');
    const { readVibes } = await import('./artifactInbox');
    const a = await seedArtifact();
    const failing: VibeRunner = vi.fn(async () => { throw Object.assign(new Error('Command failed'), { stderr: 'эмбеддеры недоступны\n', code: 1 }); });
    await expect(recordVibe({ artifactId: a.id, file: shot, ref: 'c1' }, cfg, failing))
      .rejects.toMatchObject({ status: 502, message: expect.stringContaining('эмбеддеры недоступны') });
    expect(readVibes()).toEqual([]);
  });

  it.each([
    ['not json at all', 'inside: dist=0.18'],
    ['empty stdout', ''],
    ['unknown verdict', JSON.stringify({ ...ok, verdict: 'maybe' })],
    ['string dist', JSON.stringify({ ...ok, dist: '0.18' })],
    ['missing radius', JSON.stringify({ dist: 0.1, verdict: 'edge', ref: 'c1', view: 'both' })],
    ['non-finite dist', '{"dist": NaN, "radius_p90": 0.2, "verdict": "inside", "ref": "c1", "view": "both"}'],
  ])('rejects an out-of-contract answer (%s) with 502 and writes nothing', async (_name, stdout) => {
    const { recordVibe } = await import('./vibeCheck');
    const { readVibes } = await import('./artifactInbox');
    const a = await seedArtifact();
    await expect(recordVibe({ artifactId: a.id, file: shot, ref: 'c1' }, cfg, runnerOf(stdout))).rejects.toMatchObject({ status: 502 });
    expect(readVibes()).toEqual([]);
  });

  it('never writes the decisions ledger', async () => {
    const { recordVibe } = await import('./vibeCheck');
    const { readDecisions } = await import('./artifactInbox');
    const a = await seedArtifact();
    await recordVibe({ artifactId: a.id, file: shot, ref: 'c1' }, cfg, runnerOf(JSON.stringify({ ...ok, verdict: 'outside' })));
    expect(readDecisions()).toEqual([]);
  });

  describe('handleVibeRequest (the HTTP body contract)', () => {
    it('200 with the summary, without the file path', async () => {
      const { handleVibeRequest } = await import('./vibeCheck');
      const a = await seedArtifact();
      const r = await handleVibeRequest(JSON.stringify({ artifactId: a.id, file: shot, ref: 'c1' }), cfg, runnerOf(JSON.stringify(ok)));
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ ok: true, vibe: { verdict: 'inside', dist: 0.18, radius_p90: 0.22, ref: 'c1', view: 'both' } });
      expect(JSON.stringify(r.body)).not.toContain('node.png');
    });

    it.each([
      ['broken json', '{nope'],
      ['no artifactId', JSON.stringify({ file: 'x.png', ref: 'c1' })],
      ['artifactId not a string', JSON.stringify({ artifactId: 7, file: 'x.png', ref: 'c1' })],
      ['no file', JSON.stringify({ artifactId: 'a', ref: 'c1' })],
      ['no ref', JSON.stringify({ artifactId: 'a', file: 'x.png' })],
      ['body is an array', '[]'],
    ])('400 on %s', async (_n, body) => {
      const { handleVibeRequest } = await import('./vibeCheck');
      const runner = runnerOf(JSON.stringify(ok));
      const r = await handleVibeRequest(body, cfg, runner);
      expect(r.status).toBe(400);
      expect(r.body).toMatchObject({ ok: false, error: expect.any(String) });
      expect(runner).not.toHaveBeenCalled();
    });

    it('maps VibeError statuses 1:1 and unexpected errors to 500', async () => {
      const { handleVibeRequest } = await import('./vibeCheck');
      const r404 = await handleVibeRequest(JSON.stringify({ artifactId: 'ghost', file: shot, ref: 'c1' }), cfg, runnerOf(JSON.stringify(ok)));
      expect(r404.status).toBe(404);
      const a = await seedArtifact();
      const boom: VibeRunner = vi.fn(async () => { throw new Error('boom'); });
      const r502 = await handleVibeRequest(JSON.stringify({ artifactId: a.id, file: shot, ref: 'c1' }), cfg, boom);
      expect(r502.status).toBe(502);
    });
  });

  describe('vibeConfig', () => {
    it('defaults stay local and respect env overrides', async () => {
      const { vibeConfig } = await import('./vibeCheck');
      const d = vibeConfig({});
      expect(d.python).toBe('python');
      expect(d.script).toBe('');
      expect(d.fileRoot.endsWith('.sovern')).toBe(true);
      expect(d.index).toBe(join(d.fileRoot, 'mood'));
      expect(d.timeoutMs).toBeGreaterThanOrEqual(30_000);
      const o = vibeConfig({ SOVERN_PYTHON: 'p', SOVERN_TASTE_MOOD_SCRIPT: 's', SOVERN_TASTE_MOOD_INDEX: 'i', SOVERN_VIBE_FILE_ROOT: 'r', SOVERN_VIBE_TIMEOUT_MS: '5000' });
      expect(o).toEqual({ python: 'p', script: 's', index: 'i', fileRoot: 'r', timeoutMs: 5000 });
      expect(vibeConfig({ SOVERN_VIBE_TIMEOUT_MS: 'abc' }).timeoutMs).toBe(d.timeoutMs);
      expect(vibeConfig({ SOVERN_VIBE_TIMEOUT_MS: '0' }).timeoutMs).toBe(d.timeoutMs);
    });
  });

  describe('execRunner (real child process)', () => {
    it('passes argv verbatim without a shell', async () => {
      const { execRunner } = await import('./vibeCheck');
      const r = await execRunner(process.execPath, ['-e', 'console.log(process.argv[1])', 'a&b|c>d'], 15_000);
      expect(r.stdout.trim()).toBe('a&b|c>d');
    });

    it('rejects on a non-zero exit and keeps stderr for the message', async () => {
      const { execRunner } = await import('./vibeCheck');
      await expect(execRunner(process.execPath, ['-e', 'console.error("плохо"); process.exit(3)'], 15_000))
        .rejects.toMatchObject({ stderr: expect.stringContaining('плохо') });
    });

    it('kills a hung child at the timeout', async () => {
      const { execRunner } = await import('./vibeCheck');
      const t0 = Date.now();
      await expect(execRunner(process.execPath, ['-e', 'setTimeout(()=>{}, 60000)'], 400)).rejects.toBeTruthy();
      expect(Date.now() - t0).toBeLessThan(10_000);
    });
  });
});
