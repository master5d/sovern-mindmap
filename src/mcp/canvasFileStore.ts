import {
  readFileSync,
  writeFileSync,
  renameSync,
  rmSync,
  existsSync,
  mkdirSync,
  openSync,
  closeSync,
  writeSync,
  statSync,
} from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { JSONCanvas, JSONCanvasNode, JSONCanvasEdge } from '../types/index.js';
import { resolveBoardPaths, normalizeBoardPath, DEFAULT_BOARD_PATH } from './boardSources.js';
import { readBoardIndex } from './boardIndex.js';
import { indexGraph } from '../shared/rollup.js';

export { DEFAULT_BOARD_PATH } from './boardSources.js';

export function resolveBoardPath(): string {
  const single = process.env.SOVERN_BOARD?.trim();
  const many = process.env.SOVERN_BOARDS?.trim();
  if (single && !many) {
    return normalizeBoardPath(single);
  }

  const { paths, note } = resolveBoardPaths();
  if (note) {
    console.warn(`[SOVRN] ${note}`);
  }
  const index = readBoardIndex(paths);
  const writable = index.find((b) => b.writable);
  if (writable) return writable.path;

  const readable = index.find((b) => !b.error);
  if (readable) {
    console.warn(
      `[SOVRN] среди живых бордов нет ни одного пишущего (нет scripts/fb.mjs рядом); беру первый читаемый: ${readable.path}`,
    );
    return readable.path;
  }

  const first = index[0];
  console.warn(
    `[SOVRN] среди живых бордов нет ни одного пишущего, и выбранный борд не читается: ${first?.error ?? 'нет бордов'} (${first?.path ?? DEFAULT_BOARD_PATH})`,
  );
  return first?.path ?? DEFAULT_BOARD_PATH;
}

export function assertCanvasShape(parsed: unknown, path: string): asserts parsed is JSONCanvas {
  const c = parsed as JSONCanvas;
  if (!Array.isArray(c?.nodes) || !Array.isArray(c?.edges)) {
    throw new Error(`${path}: not a JSON Canvas file (expected {"nodes":[...],"edges":[...]})`);
  }
}

export const LOCK_TIMEOUT_MS = 5_000;

export const LOCK_STALE_MS = 30_000;

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export function withFileLock<T>(
  target: string,
  fn: () => T,
  opts: { timeoutMs?: number; staleMs?: number } = {}
): T {
  const timeoutMs = opts.timeoutMs ?? LOCK_TIMEOUT_MS;
  const staleMs = opts.staleMs ?? LOCK_STALE_MS;
  const lockPath = `${target}.lock`;
  mkdirSync(dirname(target), { recursive: true });
  const deadline = Date.now() + timeoutMs;
  let fd: number;
  for (;;) {
    try {
      fd = openSync(lockPath, 'wx');
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      let ageMs: number;
      try {
        ageMs = Date.now() - statSync(lockPath).mtimeMs;
      } catch {
        continue;
      }
      if (ageMs > staleMs) {
        rmSync(lockPath, { force: true });
        continue;
      }
      if (Date.now() >= deadline) {
        throw new Error(
          `${target}: busy — held by another process (${lockPath}, ${Math.round(ageMs)}ms old); ` +
            `mutation aborted instead of overwriting their write`
        );
      }
      sleepSync(15);
    }
  }
  try {
    writeSync(fd, `${process.pid}\n`);
    return fn();
  } finally {
    try {
      closeSync(fd);
    } finally {
      rmSync(lockPath, { force: true });
    }
  }
}

export class CanvasFileStore {

  constructor(
    readonly path: string,
    private readonly lockOpts: { timeoutMs?: number; staleMs?: number } = {}
  ) {}

  exists(): boolean {
    return existsSync(this.path);
  }

  read(): JSONCanvas {
    if (!existsSync(this.path)) return { nodes: [], edges: [] };
    return this.snapshot().canvas;
  }

  snapshot(): { canvas: JSONCanvas; raw: string } {
    let parsed: unknown;
    let raw: string;
    try {
      raw = readFileSync(this.path, 'utf8');
      parsed = JSON.parse(raw);
    } catch (e) {
      throw new Error(`${this.path}: unreadable JSON Canvas: ${(e as Error).message}`);
    }
    assertCanvasShape(parsed, this.path);
    return { canvas: parsed, raw };
  }

  mutate<T>(fn: (canvas: JSONCanvas) => T): T {
    return withFileLock(this.path, () => {
      const canvas = this.read();
      const result = fn(canvas);
      writeTextAtomic(this.path, JSON.stringify(canvas, null, 2) + '\n');
      return result;
    }, this.lockOpts);
  }
}

export function writeTextAtomic(path: string, raw: string, mode?: number): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}-${randomUUID().slice(0, 8)}.tmp`;
  try {
    writeFileSync(tmp, raw, { encoding: 'utf8', flag: 'wx', mode: mode ?? (existsSync(path) ? statSync(path).mode & 0o777 : 0o600) });
    renameSync(tmp, path);
  } catch (e) {
    try {
      rmSync(tmp, { force: true });
    } catch {
      /* уборка tmp не важнее исходной ошибки */
    }
    throw e;
  }
}

export const SOVERN_LAYERS = [
  'human', 'boss', 'skills', 'coding', 'gateway', 'memory', 'tools',
  'observability', 'hosting', 'projects',
  'lms', 'blog', 'hub', 'mentor', 'workers', 'course', 'infra',
] as const;
export const SOVERN_STATUSES = ['idle', 'pending', 'active', 'done', 'blocked'] as const;

function assertIn(kind: string, value: string, allowed: readonly string[]): void {
  if (!allowed.includes(value)) {
    throw new Error(`Unknown ${kind} "${value}". Use exactly one of: ${allowed.join(', ')}`);
  }
}

export interface CreateNodeInput {
  id?: string;
  label: string;
  layer: string;
  parentId?: string;
  status?: string;
  budget?: number;
}

export function createCanvasNode(canvas: JSONCanvas, input: CreateNodeInput): JSONCanvasNode {
  assertIn('layer', input.layer, SOVERN_LAYERS);
  if (input.status !== undefined) assertIn('status', input.status, SOVERN_STATUSES);
  if (input.parentId && !canvas.nodes.some((n) => n.id === input.parentId)) {
    throw new Error(`Parent node not found: ${input.parentId}`);
  }
  const id = input.id ?? randomUUID();
  if (!id.trim() || canvas.nodes.some(n => n.id === id)) throw new Error('Invalid or duplicate node ID');
  if (input.parentId && canvas.edges.some(e => e.id === 'e-' + input.parentId + '-' + id))
    throw new Error('Duplicate parent link ID');
  const node: JSONCanvasNode = {
    id,
    type: 'text',
    x: Math.round(Math.random() * 500),
    y: Math.round(Math.random() * 500),
    width: 200,
    height: 80,
    text: input.label,
    metadata: {
      'sovern:layer': input.layer,
      'sovern:status': input.status ?? 'idle',
      'sovern:created': new Date().toISOString(),
    },
  };
  if (input.budget !== undefined) node.metadata!['sovern:budget'] = input.budget;
  canvas.nodes.push(node);
  if (input.parentId) {
    canvas.edges.push({
      id: `e-${input.parentId}-${node.id}`,
      fromNode: input.parentId,
      toNode: node.id,
    });
  }
  return node;
}

export interface UpdateNodePatch {
  label?: string;
  status?: string;
  budget?: number;
  agent?: string;
}

export function updateCanvasNode(canvas: JSONCanvas, nodeId: string, patch: UpdateNodePatch): JSONCanvasNode {
  const node = canvas.nodes.find((n) => n.id === nodeId);
  if (!node) throw new Error(`Node not found: ${nodeId}`);
  if (patch.status !== undefined) assertIn('status', patch.status, SOVERN_STATUSES);
  if (patch.label !== undefined) node.text = patch.label;
  const meta = (node.metadata ??= {});
  if (patch.status !== undefined) meta['sovern:status'] = patch.status;
  if (patch.budget !== undefined) meta['sovern:budget'] = patch.budget;
  if (patch.agent !== undefined) meta['sovern:agent'] = patch.agent;
  return node;
}

function indexCanvas(canvas: JSONCanvas) {
  const structural = canvas.edges.filter(e => !e.metadata?.['sovern:direction']);
  return indexGraph(canvas.nodes, structural, e => [e.fromNode, e.toNode]);
}

export function readCanvasBranch(canvas: JSONCanvas, rootId: string): JSONCanvas {
  const inTree = new Set<string>();
  const branchEdges: JSONCanvasEdge[] = [];
  indexCanvas(canvas).visit(rootId, n => inTree.add(n.id), e => branchEdges.push(e));
  return {
    nodes: canvas.nodes.filter((n) => inTree.has(n.id)),
    edges: branchEdges,
  };
}

export function calculateCanvasRollup(canvas: JSONCanvas, rootId: string): number {
  return indexCanvas(canvas).budget(rootId, n => n.metadata?.['sovern:budget']);
}
