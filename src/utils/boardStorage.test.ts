import { afterEach, expect, it, vi } from 'vitest';
import capability from '../../src-tauri/capabilities/default.json';
import { migrateLegacyWorkspace, saveBoardContent, saveBoardsRegistry } from './boardStorage';
const { write, mkdir } = vi.hoisted(() => ({ write: vi.fn(), mkdir: vi.fn(async () => {}) }));
vi.mock('@tauri-apps/api/path', () => ({
  appDataDir: async () => '/app',
  join: async (...parts: string[]) => parts.join('/'),
}));
vi.mock('@tauri-apps/plugin-fs', () => ({
  writeTextFile: write,
  mkdir,
  exists: async () => false,
  readTextFile: vi.fn(),
}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('permits first-run creation of the app directory and its boards folder', () => {
  expect(capability.permissions).toContainEqual({
    identifier: 'fs:allow-mkdir',
    allow: expect.arrayContaining([{ path: '$APPDATA' }, { path: '$APPDATA/boards' }]),
  });
});

it('reports a failed app directory creation and retries cleanly on first run', async () => {
  vi.stubGlobal('__TAURI_INTERNALS__', {});
  mkdir.mockRejectedValueOnce(new Error('mkdir denied'));
  await expect(migrateLegacyWorkspace()).rejects.toThrow('mkdir denied');
  expect(write).not.toHaveBeenCalled();

  const registry = await migrateLegacyWorkspace();
  expect(mkdir).toHaveBeenCalledWith('/app', { recursive: true });
  expect(write).toHaveBeenCalledTimes(1);
  expect(write).toHaveBeenCalledWith('/app/boards.json', JSON.stringify(registry, null, 2));
});

it('serializes Tauri writes and recovers after an I/O failure', async () => {
  vi.stubGlobal('__TAURI_INTERNALS__', {});
  let reject!: (reason: Error) => void;
  const slow = new Promise<void>((_, fail) => {
    reject = fail;
  });
  write.mockReturnValueOnce(slow).mockResolvedValueOnce(undefined);
  const first = saveBoardContent('a', [], []);
  const second = saveBoardsRegistry({ boards: [{ name: 'A', id: 'a', kind: 'user' }], activeBoardId: 'a' });
  await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(1));
  expect(write.mock.calls[0][0]).toBe('/app/boards/a.canvas');
  reject(new Error('disk full'));
  await expect(first).rejects.toThrow('disk full');
  await second;
  expect(write.mock.calls[1][0]).toBe('/app/boards.json');
});
