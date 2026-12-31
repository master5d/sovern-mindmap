import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appendVibe, readArtifacts, vibeShotsDir, type VibeEntry, type VibeSummary, type VibeVerdict } from './artifactInbox.js';
import { resolveContained } from './pathContainment.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, '..', '..');

const DEFAULT_TIMEOUT_MS = 90_000;
const REF_RE = /^(c\d{1,3}|sel-[A-Za-z0-9_-]{1,64})$/;
const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const VERDICTS: readonly VibeVerdict[] = ['inside', 'edge', 'outside'];

export const VIBE_SHOT_MAX_BYTES = 2 * 1024 * 1024;
const SHOT_B64_MAX = Math.ceil((VIBE_SHOT_MAX_BYTES * 4) / 3);

export const VIBE_BODY_LIMIT_BYTES = SHOT_B64_MAX + 16 * 1024;
const PNG_PREFIX = 'data:image/png;base64,';
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

export const isVibeRef = (s: unknown): s is string => typeof s === 'string' && REF_RE.test(s);

export interface VibeConfig {
  python: string;
  script: string;
  index: string;

  fileRoot: string;
  timeoutMs: number;
}

export function vibeConfig(env: NodeJS.ProcessEnv = process.env): VibeConfig {
  const t = Number(env.SOVERN_VIBE_TIMEOUT_MS);
  return {
    python: env.SOVERN_PYTHON || 'python',
    script: env.SOVERN_TASTE_MOOD_SCRIPT || '',
    index: env.SOVERN_TASTE_MOOD_INDEX || join(repoRoot, '.sovern', 'mood'),
    fileRoot: env.SOVERN_VIBE_FILE_ROOT || join(repoRoot, '.sovern'),
    timeoutMs: Number.isFinite(t) && t > 0 ? t : DEFAULT_TIMEOUT_MS,
  };
}

export type VibeRunner = (cmd: string, args: string[], timeoutMs: number) => Promise<{ stdout: string; stderr: string }>;

export const execRunner: VibeRunner = (cmd, args, timeoutMs) =>
  new Promise((resolve, reject) => {
    execFile(
      cmd,
      args,
      {
        timeout: timeoutMs,
        windowsHide: true,
        maxBuffer: 1024 * 1024,
        encoding: 'utf8',
        env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
      },
      (err, stdout, stderr) => {
        if (err) reject(Object.assign(err, { stdout, stderr }));
        else resolve({ stdout, stderr });
      },
    );
  });

export class VibeError extends Error {
  status: 400 | 404 | 413 | 502 | 503;
  constructor(message: string, status: 400 | 404 | 413 | 502 | 503) {
    super(message);
    this.name = 'VibeError';
    this.status = status;
  }
}

function lastLine(text: unknown): string {
  const lines = String(text ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return lines.length ? lines[lines.length - 1] : '';
}

function failureText(e: any, cfg: VibeConfig): string {
  const fromStderr = lastLine(e?.stderr);
  if (fromStderr) return fromStderr;
  if (e?.killed) return `timed out after ${Math.round(cfg.timeoutMs / 1000)} s`;
  if (e?.code === 'ENOENT') return `python not found (${cfg.python})`;
  return lastLine(e?.message) || 'unknown failure';
}

interface CheckResult { dist: number; radius_p90: number; verdict: VibeVerdict; ref: string; view: string }

function parseCheck(stdout: string): CheckResult {
  const line = lastLine(stdout);
  if (!line) throw new VibeError('vibe check printed nothing', 502);
  let o: any;
  try {
    o = JSON.parse(line);
  } catch {
    throw new VibeError('vibe check output is not JSON', 502);
  }
  if (
    !o || typeof o !== 'object' ||
    !VERDICTS.includes(o.verdict) ||
    !Number.isFinite(o.dist) || !Number.isFinite(o.radius_p90) ||
    typeof o.ref !== 'string' || typeof o.view !== 'string'
  ) {
    throw new VibeError('vibe check output is out of contract', 502);
  }
  return { dist: o.dist, radius_p90: o.radius_p90, verdict: o.verdict, ref: o.ref, view: o.view };
}

export const summaryOf = (v: VibeEntry): VibeSummary => ({
  ts: v.ts, verdict: v.verdict, dist: v.dist, radius_p90: v.radius_p90, ref: v.ref, view: v.view,
});

function decodePngDataUrl(png: unknown): Buffer {
  if (typeof png !== 'string' || !png.startsWith(PNG_PREFIX)) throw new VibeError('png must be a data:image/png;base64 URL', 400);
  const b64 = png.slice(PNG_PREFIX.length);
  if (b64.length > SHOT_B64_MAX + 4) throw new VibeError(`png is larger than ${VIBE_SHOT_MAX_BYTES} bytes`, 413);
  if (b64.length % 4 !== 0 || !BASE64_RE.test(b64)) throw new VibeError('png is not valid base64', 400);
  const bytes = Buffer.from(b64, 'base64');
  if (bytes.length > VIBE_SHOT_MAX_BYTES) throw new VibeError(`png is larger than ${VIBE_SHOT_MAX_BYTES} bytes`, 413);
  if (bytes.length < 33 || !bytes.subarray(0, 8).equals(PNG_SIGNATURE) || bytes.subarray(12, 16).toString('latin1') !== 'IHDR') {
    throw new VibeError('png is not a PNG image', 400);
  }
  return bytes;
}

function assertArtifactExists(artifactId: string): void {
  if (!readArtifacts().some((a) => a.id === artifactId)) throw new VibeError(`unknown artifactId: ${artifactId}`, 404);
}

export async function recordVibe(
  input: { artifactId: unknown; file?: unknown; png?: unknown; ref: unknown },
  cfg: VibeConfig = vibeConfig(),
  runner: VibeRunner = execRunner,
): Promise<VibeEntry> {
  const { artifactId, file, png, ref } = input;
  if (typeof artifactId !== 'string' || !artifactId) throw new VibeError('missing artifactId', 400);
  const hasFile = file !== undefined && file !== null;
  const hasPng = png !== undefined && png !== null;
  if (hasFile && hasPng) throw new VibeError('give either file or png, not both', 400);
  if (!hasFile && !hasPng) throw new VibeError('missing file or png', 400);
  if (typeof ref !== 'string' || !REF_RE.test(ref)) throw new VibeError('invalid ref (expected c<id> or sel-<id>)', 400);

  let target: string;
  let stored = false;
  if (hasPng) {
    const bytes = decodePngDataUrl(png);
    assertArtifactExists(artifactId);
    mkdirSync(vibeShotsDir(), { recursive: true });
    target = join(vibeShotsDir(), `${randomUUID()}.png`);
    writeFileSync(target, bytes);
    stored = true;
  } else {
    if (typeof file !== 'string' || !file) throw new VibeError('missing file', 400);
    if (!IMAGE_EXT.has(extname(file).toLowerCase())) throw new VibeError('file must be .png, .jpg, .jpeg or .webp', 400);
    const contained = resolveContained(file, cfg.fileRoot);
    if (!contained.ok) throw new VibeError('file must resolve under the configured workspace', 400);
    if (!existsSync(contained.path) || !statSync(contained.path).isFile()) throw new VibeError('file not found', 400);
    assertArtifactExists(artifactId);
    target = contained.path;
  }

  try {
    if (!cfg.script) throw new VibeError('No local moodboard adapter configured', 503);
    const args = [cfg.script, 'check', '--index', cfg.index, '--file', target, '--ref', ref, '--json'];
    let out: { stdout: string; stderr: string };
    try {
      out = await runner(cfg.python, args, cfg.timeoutMs);
    } catch (e) {
      throw new VibeError(`vibe check failed: ${failureText(e, cfg)}`, 502);
    }
    const r = parseCheck(out.stdout);
    return appendVibe({ artifactId, file: target, ...r });
  } catch (e) {
    if (stored) rmSync(target, { force: true });
    throw e;
  }
}

export async function handleVibeRequest(
  rawBody: string,
  cfg: VibeConfig = vibeConfig(),
  runner: VibeRunner = execRunner,
): Promise<{ status: number; body: Record<string, unknown> }> {
  let parsed: any;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return { status: 400, body: { ok: false, error: 'body is not valid JSON' } };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { status: 400, body: { ok: false, error: 'body must be a JSON object' } };
  }
  try {
    const v = await recordVibe({ artifactId: parsed.artifactId, file: parsed.file, png: parsed.png, ref: parsed.ref }, cfg, runner);
    return { status: 200, body: { ok: true, vibe: summaryOf(v) } };
  } catch (e) {
    if (e instanceof VibeError) return { status: e.status, body: { ok: false, error: e.message } };
    return { status: 500, body: { ok: false, error: String(e) } };
  }
}
