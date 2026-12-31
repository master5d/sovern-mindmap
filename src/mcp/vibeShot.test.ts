import { describe, it, expect, beforeEach, vi } from 'vitest';
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { VibeConfig, VibeRunner } from './vibeCheck';

const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const URL_PNG = `data:image/png;base64,${PNG_B64}`;

describe('vibe: png data-URL input', () => {
  let dir: string;
  let cfg: VibeConfig;
  const ok = { dist: 0.18, radius_p90: 0.22, verdict: 'inside', ref: 'c1', view: 'both' };
  const runnerOf = (stdout: string): VibeRunner & ReturnType<typeof vi.fn> =>
    vi.fn(async () => ({ stdout, stderr: '' })) as any;
  const shotsDir = () => join(dir, 'vibe-shots');
  const shots = () => (existsSync(shotsDir()) ? readdirSync(shotsDir()) : []);

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'sovern-vibeshot-'));
    process.env.SOVERN_ARTIFACT_DIR = dir;
    cfg = { python: 'py-test', script: 'C:/x/taste_mood.py', index: 'C:/x/_derived/mood', fileRoot: mkdtempSync(join(tmpdir(), 'sovern-root-')), timeoutMs: 1000 };
  });

  async function seed() {
    const { appendArtifact } = await import('./artifactInbox');
    return appendArtifact({ code: 'const App=()=>null;', name: 'V1' });
  }

  it('stores the decoded PNG under vibe-shots with a server-made name and checks that file', async () => {
    const { recordVibe } = await import('./vibeCheck');
    const { readVibes } = await import('./artifactInbox');
    const a = await seed();
    const runner = runnerOf(JSON.stringify(ok));
    const v = await recordVibe({ artifactId: a.id, png: URL_PNG, ref: 'c1' }, cfg, runner);
    const files = shots();
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^[0-9a-f-]{36}\.png$/);
    expect(readFileSync(join(shotsDir(), files[0])).equals(Buffer.from(PNG_B64, 'base64'))).toBe(true);
    const args = runner.mock.calls[0][1] as string[];
    expect(args[args.indexOf('--file') + 1]).toBe(v.file);
    expect(v.file!.replace(/\\/g, '/')).toContain('/vibe-shots/');
    expect(readVibes()).toHaveLength(1);
  });

  it.each([
    ['both file and png', { file: 'x.png', png: URL_PNG }, 'not both'],
    ['neither file nor png', {}, 'missing file or png'],
  ])('refuses %s with 400 and runs nothing', async (_n, extra, reason) => {
    const { recordVibe } = await import('./vibeCheck');
    const a = await seed();
    const runner = runnerOf(JSON.stringify(ok));
    await expect(recordVibe({ artifactId: a.id, ref: 'c1', ...(extra as object) } as any, cfg, runner))
      .rejects.toMatchObject({ status: 400, message: expect.stringContaining(reason) });
    expect(runner).not.toHaveBeenCalled();
    expect(shots()).toEqual([]);
  });

  it.each([
    ['not a string', 12345],
    ['empty', ''],
    ['a jpeg data-URL', `data:image/jpeg;base64,${PNG_B64}`],
    ['bare base64 without the data-URL prefix', PNG_B64],
    ['non-base64 characters', 'data:image/png;base64,@@@not base64@@@'],
    ['a GIF behind a PNG header', 'data:image/png;base64,' + Buffer.from('GIF89a-this-is-not-a-png-at-all').toString('base64')],
    ['a PNG signature with no IHDR', 'data:image/png;base64,' + Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]).toString('base64')],
  ])('refuses png that is %s: 400, nothing written, nothing run', async (_n, png) => {
    const { recordVibe } = await import('./vibeCheck');
    const a = await seed();
    const runner = runnerOf(JSON.stringify(ok));
    await expect(recordVibe({ artifactId: a.id, png, ref: 'c1' } as any, cfg, runner)).rejects.toMatchObject({ status: 400 });
    expect(runner).not.toHaveBeenCalled();
    expect(shots()).toEqual([]);
  });

  it('refuses a blob that has an IHDR chunk but not the PNG signature', async () => {
    const { recordVibe } = await import('./vibeCheck');
    const a = await seed();
    const blob = Buffer.concat([Buffer.alloc(8), Buffer.from([0, 0, 0, 13]), Buffer.from('IHDR'), Buffer.alloc(24)]);
    await expect(recordVibe({ artifactId: a.id, png: 'data:image/png;base64,' + blob.toString('base64'), ref: 'c1' }, cfg, runnerOf(JSON.stringify(ok))))
      .rejects.toMatchObject({ status: 400, message: expect.stringContaining('not a PNG') });
    expect(shots()).toEqual([]);
  });

  it('checks the data-URL prefix itself: a valid PNG behind a wrong 22-character head is refused', async () => {
    const { recordVibe } = await import('./vibeCheck');
    const a = await seed();
    const runner = runnerOf(JSON.stringify(ok));
    await expect(recordVibe({ artifactId: a.id, png: 'A'.repeat('data:image/png;base64,'.length) + PNG_B64, ref: 'c1' }, cfg, runner))
      .rejects.toMatchObject({ status: 400, message: expect.stringContaining('data:image/png;base64') });
    expect(runner).not.toHaveBeenCalled();
    expect(shots()).toEqual([]);
  });

  it('gives every capture its own file: two shots of one artifact never overwrite each other', async () => {
    const { recordVibe } = await import('./vibeCheck');
    const a = await seed();
    const v1 = await recordVibe({ artifactId: a.id, png: URL_PNG, ref: 'c1' }, cfg, runnerOf(JSON.stringify(ok)));
    const v2 = await recordVibe({ artifactId: a.id, png: URL_PNG, ref: 'c1' }, cfg, runnerOf(JSON.stringify(ok)));
    expect(v1.file).not.toBe(v2.file);
    expect(shots()).toHaveLength(2);
    expect(shots().join(' ')).not.toContain(a.id);
  });

  it('refuses a 40-byte blob that has the PNG signature but no IHDR chunk', async () => {
    const { recordVibe } = await import('./vibeCheck');
    const a = await seed();
    const blob = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), Buffer.from('IDAT'), Buffer.alloc(24)]);
    const runner = runnerOf(JSON.stringify(ok));
    await expect(recordVibe({ artifactId: a.id, png: 'data:image/png;base64,' + blob.toString('base64'), ref: 'c1' }, cfg, runner))
      .rejects.toMatchObject({ status: 400, message: expect.stringContaining('not a PNG') });
    expect(shots()).toEqual([]);
  });

  it('refuses a PNG exactly one byte over the cap although its base64 passes the length pre-check', async () => {
    const { recordVibe, VIBE_SHOT_MAX_BYTES } = await import('./vibeCheck');
    const a = await seed();
    const tiny = Buffer.from(PNG_B64, 'base64');
    const edge = Buffer.concat([tiny, Buffer.alloc(VIBE_SHOT_MAX_BYTES + 1 - tiny.length)]);
    expect(edge.length).toBe(VIBE_SHOT_MAX_BYTES + 1);
    const runner = runnerOf(JSON.stringify(ok));
    await expect(recordVibe({ artifactId: a.id, png: 'data:image/png;base64,' + edge.toString('base64'), ref: 'c1' }, cfg, runner))
      .rejects.toMatchObject({ status: 413 });
    const exact = Buffer.concat([tiny, Buffer.alloc(VIBE_SHOT_MAX_BYTES - tiny.length)]);
    await expect(recordVibe({ artifactId: a.id, png: 'data:image/png;base64,' + exact.toString('base64'), ref: 'c1' }, cfg, runnerOf(JSON.stringify(ok)))).resolves.toBeTruthy();
  });

  it('refuses a PNG over the cap with 413 before decoding it to disk', async () => {
    const { recordVibe, VIBE_SHOT_MAX_BYTES } = await import('./vibeCheck');
    const a = await seed();
    const big = Buffer.concat([Buffer.from(PNG_B64, 'base64'), Buffer.alloc(VIBE_SHOT_MAX_BYTES)]);
    const runner = runnerOf(JSON.stringify(ok));
    await expect(recordVibe({ artifactId: a.id, png: 'data:image/png;base64,' + big.toString('base64'), ref: 'c1' }, cfg, runner))
      .rejects.toMatchObject({ status: 413 });
    expect(runner).not.toHaveBeenCalled();
    expect(shots()).toEqual([]);
  });

  it('knows the artifact before it writes anything: unknown id is 404 and leaves no file', async () => {
    const { recordVibe } = await import('./vibeCheck');
    const runner = runnerOf(JSON.stringify(ok));
    await expect(recordVibe({ artifactId: 'ghost', png: URL_PNG, ref: 'c1' }, cfg, runner)).rejects.toMatchObject({ status: 404 });
    expect(shots()).toEqual([]);
  });

  it.each([
    ['the check fails', async () => { throw Object.assign(new Error('boom'), { stderr: 'beast down' }); }],
    ['the check is out of contract', async () => ({ stdout: '{"verdict":"great"}', stderr: '' })],
  ])('removes the stored shot when %s (502) and records no vibe', async (_n, impl) => {
    const { recordVibe } = await import('./vibeCheck');
    const { readVibes } = await import('./artifactInbox');
    const a = await seed();
    const runner = vi.fn(impl as any) as any;
    await expect(recordVibe({ artifactId: a.id, png: URL_PNG, ref: 'c1' }, cfg, runner)).rejects.toMatchObject({ status: 502 });
    expect(shots()).toEqual([]);
    expect(readVibes()).toEqual([]);
  });

  it('serves it over the HTTP contract and never shows the server-side path', async () => {
    const { handleVibeRequest } = await import('./vibeCheck');
    const a = await seed();
    const r = await handleVibeRequest(JSON.stringify({ artifactId: a.id, ref: 'c1', png: URL_PNG }), cfg, runnerOf(JSON.stringify(ok)));
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body)).not.toContain('vibe-shots');
    expect((r.body as any).vibe).toMatchObject({ verdict: 'inside', ref: 'c1' });
  });

  it('keeps a max-size shot inside the vibe route body limit (base64 + JSON envelope)', async () => {
    const { VIBE_SHOT_MAX_BYTES, VIBE_BODY_LIMIT_BYTES } = await import('./vibeCheck');
    const { BODY_LIMIT_BYTES } = await import('./httpBody');
    const body = JSON.stringify({ artifactId: 'a'.repeat(64), ref: 'sel-' + 'x'.repeat(64), png: 'data:image/png;base64,' + 'A'.repeat(Math.ceil((VIBE_SHOT_MAX_BYTES * 4) / 3)) });
    expect(Buffer.byteLength(body)).toBeLessThanOrEqual(VIBE_BODY_LIMIT_BYTES);
    expect(VIBE_BODY_LIMIT_BYTES).toBeGreaterThan(BODY_LIMIT_BYTES);
  });
});
