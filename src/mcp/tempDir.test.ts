// @vitest-environment node
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, onTestFinished } from 'vitest';
import { tempDir } from '../test/tempDir';

it('removes every directory after the test, including non-empty ones', () => {
  // Vitest runs finish hooks in reverse registration order.
  onTestFinished(() => {
    expect(existsSync(first)).toBe(false);
    expect(existsSync(second)).toBe(false);
  });
  const first = tempDir('first-');
  const second = tempDir('second-');
  writeFileSync(join(first, 'file'), 'data');
  expect(existsSync(second)).toBe(true);
});

const createsTempDir = (source: string) => /\bmkdtemp(?:Disposable)?(?:Sync)?\b/.test(source);

it('detects direct creation even if another directory is removed', () => {
  expect(createsTempDir('const dir = fs.mkdtempSync(prefix); rmSync(other);')).toBe(true);
  expect(createsTempDir('const dir = tempDir(prefix);')).toBe(false);
});

it('uses the shared tempDir helper in test files', () => {
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' });
  const violations = files.filter(file =>
    /\.(test|spec)\.[cm]?[jt]sx?$/.test(file) &&
    join('src', file) !== join('src', 'mcp', 'tempDir.test.ts') &&
    createsTempDir(readFileSync(join('src', file), 'utf8')),
  );
  expect(violations).toEqual([]);
});
