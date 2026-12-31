// @vitest-environment node
import { afterEach, beforeEach, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { CanvasSession } from './canvasSession';
import { boardSourceId } from './boardSources';
import { runCanvasTool } from './canvasTool';
import { runCli } from './cli';
import { readBoard, readView, RevisionConflict } from './cliBoard';
import { calculateCanvasRollup, readCanvasBranch } from './canvasFileStore';

let dir: string, board: string, source: string, session: CanvasSession;
const initial = '{"nodes":[],"edges":[]}';
const cli = (...args: string[]) => runCli([...args, '--board', board], session);
const edit = (...args: string[]) => cli(...args, '--revision', readBoard(board).revision);
const tool = (command: string, options: Record<string, unknown> = {}) =>
  runCanvasTool(session, { command, board: boardSourceId(board), ...options });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'canvas-codes-'));
  board = join(dir, 'a.canvas');
  source = join(dir, 'b.canvas');
  for (const file of [board, source]) writeFileSync(file, initial);
  session = new CanvasSession([board, source]);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

it('scopes capture to one session and board, with explicit > marker > default > wildcard', () => {
  expect(runCli(['codes'])).toMatchObject({ codes: expect.arrayContaining(['idea', 'open issue']) });
  expect(() => cli('capture', '--set', 'people', '--metacode', 'idea')).toThrow(/outside/);
  expect(() => cli('capture', '--custom', 'idea,missing')).toThrow(/Unknown/);
  expect(() => cli('capture', '--set', '__proto__')).toThrow(/Unknown/);
  cli('capture', '--custom', 'idea,con', '--metacode', 'idea');
  expect(readFileSync(board, 'utf8')).toBe(initial);
  edit('create', '--id', 'q', '--label', 'idea:Why?', '--metacode', 'question');
  edit('create', '--id', 'a', '--label', 'Same', '--x', '11', '--y', '-12');
  edit('create', '--id', 'b', '--label', 'Same', '--budget', '5');
  edit('create', '--id', 'c', '--label', 'con:slow', '--budget', '3');
  expect(cli('search', 'idea:Same')).toMatchObject({ result: [{ id: 'a', x: 11, y: -12 }, { id: 'b' }] });
  expect(cli('read', '--metacode', 'question')).toMatchObject({ result: [{ id: 'q', text: 'Why?' }] });
  expect(cli('search', 'slow', '--metacode', 'con')).toMatchObject({ result: [{ id: 'c' }] });
  expect(() => edit('link', '--from', 'c', '--to', 'Same', '--label', 'opposes', '--direction', 'both')).toThrow(/one node/);
  edit('link', '--id', 'against', '--from', 'c', '--to', 'b', '--label', 'opposes', '--direction', 'from-to');
  const { canvas } = readBoard(board);
  expect(canvas.nodes).toHaveLength(4);
  expect(canvas.edges).toEqual([{ id: 'against', fromNode: 'c', toNode: 'b', label: 'opposes',
    metadata: { 'sovern:direction': 'from-to' } }]);
  expect(calculateCanvasRollup(canvas, 'c')).toBe(3);
  expect(readCanvasBranch(canvas, 'c').nodes.map(node => node.id)).toEqual(['c']);
  expect(runCli(['read', '--board', board])).toMatchObject({ capture: null, canvas });
  runCli(['read', '--board', source], session);
  expect(cli('read')).toMatchObject({ capture: null });
  edit('create', '--id', 'f', '--label', 'Fallback');
  expect(cli('read', '--metacode', 'wildcard')).toMatchObject({ result: [{ id: 'f' }] });
});

it('changes code without losing status, filters the live view without changing the board', () => {
  cli('capture', '--metacode', 'task');
  edit('create', '--id', 'a', '--label', 'Plan', '--status', 'active');
  cli('stop');
  expect(session.capture).toBeUndefined();
  edit('update', 'a', '--metacode', 'future dev');
  const { revision, canvas } = readBoard(board);
  expect(canvas.nodes[0].metadata).toMatchObject({ 'sovern:status': 'active', 'sovern:metacode': 'future dev' });
  cli('filter', 'future-dev:Plan');
  expect(readView(board)?.query).toBe('future-dev:Plan');
  cli('filter', '--clear');
  expect(readView(board)?.query).toBe('');
  expect(() => cli('filter', 'idea:', '--revision', 'old')).toThrow(RevisionConflict);
  expect(() => edit('update', 'a', '--metacode', 'unknown')).toThrow();
  expect(() => edit('create', '--id', 'a', '--label', 'duplicate')).toThrow(/duplicate/i);
  expect(readBoard(board).revision).toBe(revision);
});

it('uses configured source IDs and copies a text snapshot once without sharing positions or budgets', () => {
  const node = { id: 's', type: 'text', text: 'One', x: 1, y: 2, width: 100, height: 60,
    metadata: { 'sovern:budget': 25, 'sovern:metacode': 'idea', hidden: 'omit' } };
  const raw = JSON.stringify({ nodes: [node], edges: [] });
  writeFileSync(source, raw);
  const place = (id: string, source_board = boardSourceId(source), source_node = 's') =>
    tool('place', { id, source_board, source_node, x: -55, y: 18, revision: readBoard(board).revision });
  expect(() => place('x', source)).toThrow(/board ID/);
  expect(() => place('x', boardSourceId(board))).toThrow(/different/);
  expect(() => place('x', boardSourceId(source), 'missing')).toThrow(/one node/);
  expect(() => tool('read', { board: source })).toThrow(/board ID/);
  expect(() => tool('read', { path: source })).toThrow(/field/);
  place('copy');
  expect(() => place('again')).toThrow(/already placed/);
  expect(readBoard(board).canvas.nodes).toEqual([{ ...node, id: 'copy', x: -55, y: 18,
    metadata: { 'sovern:metacode': 'idea', 'sovern:origin': { board: boardSourceId(source), node: 's' } } }]);
  edit('update', 'copy', '--label', 'Changed');
  expect(readFileSync(source, 'utf8')).toBe(raw);
});

it('requires a fresh revision and valid endpoints, direction, label and unique edge ID', () => {
  const initialRevision = readBoard(board).revision;
  edit('create', '--label', 'First', '--id', 'first');
  edit('create', '--label', 'Second', '--id', 'second');
  const link = (patch: Record<string, unknown> = {}) => tool('link', { id: 'e', from: 'first', to: 'second',
    label: 'related', direction: 'both', revision: readBoard(board).revision, ...patch });
  expect(() => link({ revision: initialRevision })).toThrow(RevisionConflict);
  for (const patch of [{ direction: 'none' }, { to: 'missing' }, { to: 'first' }, { label: ' ' }]) {
    expect(() => link(patch)).toThrow();
  }
  expect(link()).toMatchObject({ result: { metadata: { 'sovern:direction': 'both' } } });
  expect(() => link()).toThrow(/duplicate/i);
  expect(readBoard(board).canvas.edges).toHaveLength(1);
});
