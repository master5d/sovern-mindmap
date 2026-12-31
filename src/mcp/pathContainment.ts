import { existsSync, realpathSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';

type RealpathFn = (p: string) => string;
type ExistsFn = (p: string) => boolean;

export function realpathDeepest(
  p: string,
  realpathFn: RealpathFn = realpathSync,
  existsFn: ExistsFn = existsSync,
): string {
  const abs = resolve(p);
  const tail: string[] = [];
  let cur = abs;

  for (;;) {
    if (existsFn(cur)) {
      const real = realpathFn(cur);
      return tail.length ? resolve(real, ...tail.reverse()) : real;
    }
    const parent = dirname(cur);
    if (parent === cur) return abs;
    tail.push(cur.slice(parent.length + 1));
    cur = parent;
  }
}

function isUnder(child: string, root: string): boolean {
  const c = child.toLowerCase();
  const r = root.toLowerCase().replace(new RegExp(`\\${sep}+$`), '');
  return c.startsWith(r + sep);
}

export function resolveContained(
  target: string,
  root: string,
  realpathFn: RealpathFn = realpathSync,
  existsFn: ExistsFn = existsSync,
): { ok: true; path: string } | { ok: false; reason: string } {
  const realRoot = realpathDeepest(root, realpathFn, existsFn);
  const realTarget = realpathDeepest(target, realpathFn, existsFn);
  if (!isUnder(realTarget, realRoot)) {
    return { ok: false, reason: `path resolves outside ${realRoot}` };
  }
  return { ok: true, path: realTarget };
}
