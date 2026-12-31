import { afterEach, beforeEach, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Readable } from 'node:stream';
import type { ViteDevServer } from 'vite';
import { agentBoardPlugin } from '../../scripts/agentBoard';
import { runCli } from './cli';
import { readBoard, readView, RevisionConflict, saveBoard } from './cliBoard';

let dir: string;
let board: string;
const node = (id: string) => ({ id, text: id, type: 'text', x: 0, y: 0, width: 50, height: 50 });
const initial = JSON.stringify({ nodes: [node('one'), node('two')], edges: [], metadata: { extra: 1 } });
const cli = (...args: string[]) => runCli([...args, '--board', board]);
const write = (...args: string[]) => cli(...args, '--revision', readBoard(board).revision);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cli-board-'));
  board = join(dir, 'sample.canvas');
  writeFileSync(board, initial);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

it('supports precise CLI editing, rollup, search and explicit cascading', () => {
  write('create', '--label', 'Mint', '--budget', '3', '--parent', 'one');
  expect(cli('search', 'min')).toMatchObject({ result: [{ text: 'Mint' }] });
  const child = readBoard(board).canvas.nodes[2].id;
  write('update', child, '--status', 'done', '--budget', '4');
  expect(cli('budget', 'one')).toMatchObject({ result: 4 });
  expect(() => write('delete', 'one')).toThrow('--cascade');
  write('delete', 'one', '--cascade');
  expect(readBoard(board).canvas).toMatchObject({ edges: [], nodes: [{ id: 'two' }, { id: child }] });
  write('link', '--from', 'two', '--to', child);
  const edge = readBoard(board).canvas.edges[0].id;
  write('update-link', edge, '--label', 'Next');
  expect(readBoard(board).canvas.edges[0].label).toBe('Next');
  write('unlink', edge);
  expect(readBoard(board).canvas.edges).toEqual([]);
});

it('requires an explicit board, revision and valid inputs before writing', () => {
  expect(() => runCli(['read'])).toThrow('--board');
  expect(() => cli('update', 'one', '--label', 'Test')).toThrow('--revision');
  expect(() => write('update', 'one', '--budget', 'NaN')).toThrow('budget');
  expect(() => write('link', '--from', 'one', '--to', 'absent')).toThrow('absent');
  expect(() => write('update', 'one', '--label', 'A', '--label', 'B')).toThrow('repeated');
  expect(readFileSync(board, 'utf8')).toBe(initial);
});

it('rejects stale UI or CLI writes and restores exactly one matching snapshot', () => {
  const before = readBoard(board);
  const { revision } = write('update', 'one', '--label', 'New');
  expect(() => saveBoard(board, before.revision, before.canvas)).toThrow(RevisionConflict);
  expect(() => cli('delete', 'two', '--revision', before.revision)).toThrow(RevisionConflict);
  if (!revision) throw new Error('Update did not return a revision');
  expect(cli('undo', '--revision', revision)).toMatchObject({ revision: before.revision });
  expect(readFileSync(board, 'utf8')).toBe(initial);
  expect(() => write('undo')).toThrow('No undo');
  write('delete', 'two');
  writeFileSync(board, initial + '\n');
  expect(() => write('undo')).toThrow('No undo');
});

it('updates view state independently of board bytes', () => {
  cli('focus', 'one');
  const previous = readView(board);
  cli('view', 'kanban');
  expect(readView(board)).toMatchObject({ mode: 'kanban', focus: 'one' });
  expect(readView(board)?.version).not.toBe(previous?.version);
  expect(() => cli('view', 'unknown')).toThrow('mode');
  expect(() => cli('focus', 'unknown')).toThrow('Node');
  expect(readFileSync(board, 'utf8')).toBe(initial);
});

it('serves only a fixed board over a local same-origin endpoint', async () => {
  let handle!: (req: unknown, res: unknown) => Promise<void>;
  const server = {
    config: { server: {} },
    middlewares: { use: (_route: string, handler: typeof handle) => { handle = handler; } },
  } as unknown as ViteDevServer;
  const configure = agentBoardPlugin(board).configureServer;
  if (typeof configure !== 'function') throw new Error('missing middleware');
  await Reflect.apply(configure, {}, [server]);
  const request = async (body?: unknown, origin = 'http://localhost:1420', host = 'localhost:1420') => {
    const req = Object.assign(Readable.from(body ? [JSON.stringify(body)] : []), {
      url: '/', method: body ? 'POST' : 'GET', socket: { remoteAddress: '127.0.0.1' },
      headers: { host, origin, 'content-type': 'application/json' },
    });
    let data;
    const res = { statusCode: 0, setHeader() {}, removeHeader() {}, end(raw: string) { data = JSON.parse(raw); } };
    await handle(req, res);
    return { code: res.statusCode, data };
  };
  const before = readBoard(board);
  expect(await request()).toMatchObject({ code: 200, data: before });
  expect((await request(before, 'http://example.com')).code).toBe(403);
  expect((await request(undefined, 'http://example.com', 'example.com')).code).toBe(403);
  expect((await request({ ...before, path: 'other.canvas' })).code).toBe(400);
  expect((await request({ ...before, canvas: { nodes: [null], edges: [] } })).code).toBe(400);
  before.canvas.nodes[0].text = 'New';
  expect((await request(before)).code).toBe(200);
  expect((await request(before)).code).toBe(409);
  expect(readBoard(board).canvas.nodes[0].text).toBe('New');
});
