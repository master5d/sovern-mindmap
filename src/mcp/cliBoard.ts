import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import type { JSONCanvas } from '../types/index.js';
import { assertCanvasShape, CanvasFileStore, withFileLock, writeTextAtomic } from './canvasFileStore.js';

const digest = (raw: string) => createHash('sha256').update(raw).digest('hex');

export function readBoard(path: string) {
  const { canvas, raw } = new CanvasFileStore(path).snapshot();
  return { canvas, revision: digest(raw) };
}

export class RevisionConflict extends Error {
  constructor(readonly revision: string) {
    super('Revision conflict. Read the board again before applying changes.');
  }
}

function checkRevision(revision: string, actual: string) {
  if (!revision || revision !== actual) throw new RevisionConflict(actual);
}

export function editBoard<T>(path: string, revision: string, edit: (canvas: JSONCanvas) => T) {
  return withFileLock(path, () => {
    const { canvas, raw } = new CanvasFileStore(path).snapshot();
    checkRevision(revision, digest(raw));
    const result = edit(canvas);
    const next = JSON.stringify(canvas, null, 2) + '\n';
    if (raw !== next) {
      // Only a matching postimage may consume this backup, even after a crash.
      writeTextAtomic(path + '.undo.json', JSON.stringify({ revision: digest(next), raw }), 0o600);
      writeTextAtomic(path, next);
    }
    const after = readBoard(path);
    checkRevision(digest(next), after.revision);
    return { ...after, result };
  });
}

export function saveBoard(path: string, revision: string, canvas: JSONCanvas) {
  assertCanvasShape(canvas, path);
  const nodes = new Set<string>();
  const edges = new Set<string>();
  for (const node of canvas.nodes) {
    if (typeof node?.id !== 'string' || !node.id || nodes.has(node.id)) throw new TypeError('Invalid node ID');
    nodes.add(node.id);
  }
  for (const edge of canvas.edges) {
    if (typeof edge?.id !== 'string' || !edge.id || edges.has(edge.id)
        || !nodes.has(edge.fromNode) || !nodes.has(edge.toNode)) throw new TypeError('Invalid edge');
    edges.add(edge.id);
  }
  const after = editBoard(path, revision, current => {
    current.nodes = canvas.nodes;
    current.edges = canvas.edges;
    if (canvas.metadata !== undefined) current.metadata = canvas.metadata;
  });
  return { canvas: after.canvas, revision: after.revision };
}

export function undoBoard(path: string, revision: string) {
  return withFileLock(path, () => {
    checkRevision(revision, readBoard(path).revision);
    const undo = path + '.undo.json';
    if (!existsSync(undo)) throw new Error('No undo snapshot');
    const previous = JSON.parse(readFileSync(undo, 'utf8'));
    if (previous.revision !== revision || typeof previous.raw !== 'string') {
      throw new Error('No undo snapshot for this revision');
    }
    assertCanvasShape(JSON.parse(previous.raw), undo);
    writeTextAtomic(path, previous.raw);
    const after = readBoard(path);
    checkRevision(digest(previous.raw), after.revision);
    return after;
  });
}

export const modes = ['mindmap', 'diagram', 'matrix', 'timeline', 'kanban', 'outline'] as const;
export interface BoardView {
  mode?: typeof modes[number];
  focus?: string;
  query?: string;
  version: string;
  message: string;
}

export function readView(path: string): BoardView | null {
  const file = path + '.view.json';
  if (!existsSync(file)) return null;
  const view = JSON.parse(readFileSync(file, 'utf8'));
  if (typeof view?.version !== 'string' || typeof view.message !== 'string'
      || (view.mode !== undefined && !modes.includes(view.mode))
      || (view.query !== undefined && typeof view.query !== 'string')
      || (view.focus !== undefined && typeof view.focus !== 'string')) {
    throw new Error('Invalid board view');
  }
  return view;
}

export function changeView(path: string, patch: Pick<BoardView, 'focus' | 'mode' | 'query'>, message: string, expected?: string) {
  return withFileLock(path, () => {
    const { canvas, revision } = readBoard(path);
    if (expected !== undefined) checkRevision(expected, revision);
    if (patch.focus && canvas.nodes.filter(node => node.id === patch.focus).length !== 1) {
      throw new Error('Node not found or ambiguous: ' + patch.focus);
    }
    const next = { ...readView(path), ...patch, version: randomUUID(), message };
    if (patch.query !== undefined && !patch.focus) delete next.focus;
    if (next.focus && !canvas.nodes.some(node => node.id === next.focus)) delete next.focus;
    writeTextAtomic(path + '.view.json', JSON.stringify(next), 0o600);
    const result = readView(path);
    if (result?.version !== next.version) throw new Error('View readback failed');
    return { revision, result };
  });
}
