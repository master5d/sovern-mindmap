import { createHash } from 'node:crypto';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const DEFAULT_BOARD_PATH = '.sovern/board.canvas';

export function normalizeBoardPath(p: string): string {
  const slashed = p.trim().replace(/\\/g, '/').replace(/\/+$/, '');
  return slashed.replace(/^([a-z]):/, (_m, d: string) => `${d.toUpperCase()}:`);
}

export function boardPathKey(p: string): string {
  return normalizeBoardPath(p).toLowerCase();
}

export function boardSourceId(p: string): string {
  return createHash('sha1').update(boardPathKey(p)).digest('hex').slice(0, 12);
}

function isDirectory(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function expandDirectory(p: string): string[] {
  try {
    return readdirSync(p)
      .filter((f) => f.toLowerCase().endsWith('.canvas'))
      .sort((a, b) => a.localeCompare(b))
      .map((f) => normalizeBoardPath(join(p, f)));
  } catch {
    return [normalizeBoardPath(p)];
  }
}

export function resolveBoardPaths(env: NodeJS.ProcessEnv = process.env): {
  paths: string[];
  note: string | null;
} {
  const many = env.SOVERN_BOARDS?.trim();
  const one = env.SOVERN_BOARD?.trim();

  let note: string | null = null;
  if (many && one) {
    note = 'заданы обе переменные: SOVERN_BOARDS выигрывает, SOVERN_BOARD игнорируется';
  }

  const raw = many ?? one ?? DEFAULT_BOARD_PATH;
  const entries = raw
    .split(';')
    .map((e) => e.trim())
    .filter(Boolean);

  const paths: string[] = [];
  const seen = new Set<string>();
  const emptyDirs: string[] = [];
  for (const entry of entries) {
    const entryIsDir = isDirectory(entry);
    const expanded = entryIsDir ? expandDirectory(entry) : [normalizeBoardPath(entry)];
    if (entryIsDir && expanded.length === 0) {
      emptyDirs.push(normalizeBoardPath(entry));
      continue;
    }
    for (const p of expanded) {
      const key = boardPathKey(p);
      if (seen.has(key)) continue;
      seen.add(key);
      paths.push(p);
    }
  }

  if (emptyDirs.length > 0) {
    const emptyNote = `каталог без *.canvas: ${emptyDirs.join(', ')}`;
    note = note ? `${note}; ${emptyNote}` : emptyNote;
  }

  return { paths, note };
}
