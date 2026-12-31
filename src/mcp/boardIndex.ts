import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { boardSourceId, normalizeBoardPath } from './boardSources.js';

import type { BoardSource } from '../shared/boardSource.js';
export type { BoardSource } from '../shared/boardSource.js';

export function fbCliFor(boardPath: string): string | null {
  const cli = normalizeBoardPath(join(dirname(boardPath), 'scripts', 'fb.mjs'));
  return existsSync(cli) ? cli : null;
}

interface CacheEntry {
  mtime: number;

  size: number;
  name: string;
  error?: string;
}
const nameCache = new Map<string, CacheEntry>();

export function clearBoardNameCache(): void {
  nameCache.clear();
}

function titleFrom(text: string, fallback: string): { name: string; error?: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return { name: fallback, error: `не разбирается как JSON: ${(e as Error).message}` };
  }
  const c = parsed as { nodes?: unknown; edges?: unknown; metadata?: Record<string, string> };
  if (!Array.isArray(c?.nodes) || !Array.isArray(c?.edges)) {
    return { name: fallback, error: 'не JSON Canvas: ожидались массивы nodes и edges' };
  }
  const title = c.metadata?.['desops:title'];
  return { name: typeof title === 'string' && title.trim() ? title.trim() : fallback };
}

export function readBoardIndex(paths: string[]): BoardSource[] {
  return paths.map((raw) => {
    const path = normalizeBoardPath(raw);
    const id = boardSourceId(path);
    const fallback = basename(path).replace(/\.canvas$/i, '');
    const canWrite = fbCliFor(path) !== null;

    let stat: { mtimeMs: number; size: number };
    try {
      stat = statSync(path);
    } catch (e) {
      return { id, name: fallback, path, writable: false, mtime: 0, size: 0, error: `файл недоступен: ${(e as Error).message}` };
    }
    const { mtimeMs: mtime, size } = stat;

    const hit = nameCache.get(path);
    if (hit && hit.mtime === mtime && hit.size === size) {
      return {
        id,
        name: hit.name,
        path,
        writable: hit.error ? false : canWrite,
        mtime,
        size,
        ...(hit.error ? { error: hit.error } : {}),
      };
    }

    let text: string;
    try {
      text = readFileSync(path, 'utf8');
    } catch (e) {
      return { id, name: fallback, path, writable: false, mtime, size, error: `файл не читается: ${(e as Error).message}` };
    }
    const { name, error } = titleFrom(text, fallback);
    nameCache.set(path, { mtime, size, name, error });
    return { id, name, path, writable: error ? false : canWrite, mtime, size, ...(error ? { error } : {}) };
  });
}
