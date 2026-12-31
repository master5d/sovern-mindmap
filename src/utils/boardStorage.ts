import type { Node, Edge } from '@xyflow/react';
import type { BoardMeta } from '../shared/boardSource';
import type { SOVERNNodeData } from '../types';
import { toJSONCanvas, fromJSONCanvas } from './canvasConverter';

// Helper to check if we are running inside Tauri
export const isTauri = () => typeof window !== 'undefined' && !!(window as any).__TAURI_INTERNALS__;

// ── Multi-board persistence (Canvas Project Tabs) ──────────────────────────
// Registry:      localStorage 'sovern-boards'          / appData boards.json
// Board content: localStorage 'sovern-workspace:<id>'  / appData boards/<id>.canvas
// The legacy single-workspace key ('sovern-workspace' / workspace.canvas) is
// retained for migration and explicit recovery only (safety).

export interface BoardsRegistry {
  boards: BoardMeta[];
  activeBoardId: string;
}

const prefix = import.meta.env.MODE === 'demo' ? 'mindmap-demo:' : '';
const BOARDS_REGISTRY_KEY = prefix + 'sovern-boards';
const LEGACY_WORKSPACE_KEY = prefix + 'sovern-workspace';
const boardContentKey = (id: string) => `${LEGACY_WORKSPACE_KEY}:${id}`;

// Tauri appData file helpers.
const readAppDataFile = async (relative: string): Promise<string | null> => {
  await pending;
  const { appDataDir, join } = await import('@tauri-apps/api/path');
  const { readTextFile, exists } = await import('@tauri-apps/plugin-fs');
  const path = await join(await appDataDir(), ...relative.split('/'));
  if (!(await exists(path))) return null;
  return readTextFile(path);
};

const writeFile = async (relative: string, content: string): Promise<void> => {
  const { appDataDir, join } = await import('@tauri-apps/api/path');
  const { writeTextFile, mkdir } = await import('@tauri-apps/plugin-fs');
  const parts = relative.split('/');
  const dir = parts.length > 1 ? await join(await appDataDir(), ...parts.slice(0, -1)) : await appDataDir();
  if (parts.length > 1) await mkdir(dir, { recursive: true });
  else await mkdir(dir, { recursive: true }).catch(() => {});
  await writeTextFile(await join(dir, parts[parts.length - 1]), content);
};

// Desktop file writes can finish out of order. A failed operation rejects its
// own caller, without poisoning subsequent retries.
let pending = Promise.resolve();
function enqueue(operation: () => Promise<void>) {
  const result = pending.then(operation);
  pending = result.catch(() => {});
  return result;
}
function writeAppDataFile(path: string, json: string) {
  return enqueue(() => writeFile(path, json));
}

const removeAppDataFile = async (relative: string): Promise<void> => {
  const { appDataDir, join } = await import('@tauri-apps/api/path');
  const { remove, exists } = await import('@tauri-apps/plugin-fs');
  const path = await join(await appDataDir(), ...relative.split('/'));
  if (await exists(path)) await remove(path);
};

export const loadBoardsRegistry = async (): Promise<BoardsRegistry | null> => {
  let json: string | null = null;
  if (!isTauri()) json = localStorage.getItem(BOARDS_REGISTRY_KEY);
  else json = await readAppDataFile('boards.json');
  if (!json) return null;
  try {
    const reg = JSON.parse(json);
    if (!Array.isArray(reg?.boards) || typeof reg?.activeBoardId !== 'string') return null;
    return reg as BoardsRegistry;
  } catch (error) {
    console.error('Failed to parse boards registry:', error);
    return null;
  }
};

export const saveBoardsRegistry = async (reg: BoardsRegistry): Promise<void> => {
  const json = JSON.stringify(reg, null, 2);
  if (!isTauri()) {
    localStorage.setItem(BOARDS_REGISTRY_KEY, json);
    return;
  }
  await writeAppDataFile('boards.json', json);
};

export const saveBoardContent = async (
  id: string,
  nodes: Node<SOVERNNodeData>[],
  edges: Edge[],
): Promise<void> => {
  const canvasData = toJSONCanvas(
    nodes.filter((n) => n.type !== 'lane'),
    edges,
  );
  const json = JSON.stringify(canvasData, null, 2);
  if (!isTauri()) {
    localStorage.setItem(boardContentKey(id), json);
    return;
  }
  await writeAppDataFile(`boards/${id}.canvas`, json);
};

export const loadBoardContent = async (
  id: string,
): Promise<{ nodes: Node<SOVERNNodeData>[]; edges: Edge[] } | null> => {
  let json: string | null = null;
  if (!isTauri()) json = localStorage.getItem(boardContentKey(id));
  else json = await readAppDataFile(`boards/${id}.canvas`);
  if (!json) return null;
  try {
    return fromJSONCanvas(JSON.parse(json));
  } catch (error) {
    console.error(`Failed to load board content (${id}):`, error);
    return null;
  }
};

export const deleteBoardContent = async (id: string): Promise<void> => {
  if (!isTauri()) {
    localStorage.removeItem(boardContentKey(id));
    return;
  }
  await enqueue(() => removeAppDataFile(`boards/${id}.canvas`));
};

export const readLegacy = async () =>
  isTauri() ? readAppDataFile('workspace.canvas') : localStorage.getItem(LEGACY_WORKSPACE_KEY);

/**
 * First-run migration: no boards registry yet → adopt the legacy single
 * workspace ('sovern-workspace' / workspace.canvas) as board «Main».
 * The legacy key/file is copied, never deleted. Without legacy data the
 * result is an empty «Main» (no content key → empty board on load).
 */
export const migrateLegacyWorkspace = async (): Promise<BoardsRegistry> => {
  const id = `b-${crypto.randomUUID()}`;
  const legacy = await readLegacy();
  if (legacy != null) {
    if (!isTauri()) {
      localStorage.setItem(boardContentKey(id), legacy);
    } else {
      await writeAppDataFile(`boards/${id}.canvas`, legacy);
    }
  }
  const reg: BoardsRegistry = {
    boards: [{ id, name: 'Main', kind: 'user' }],
    activeBoardId: id,
  };
  await saveBoardsRegistry(reg);
  return reg;
};
