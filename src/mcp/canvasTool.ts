import type { Tool } from '@modelcontextprotocol/server';
import { canvasCodes, codeSets } from '../shared/canvasCodes.js';
import type { CanvasSession } from './canvasSession.js';
import { runCli } from './cli.js';

const actions = ['boards', 'codes', 'read', 'search', 'filter', 'capture', 'stop', 'create', 'update', 'link', 'place'];
const text = { type: 'string' };
const fields = {
  command: { type: 'string', enum: actions },
  board: { ...text, description: 'Configured ID from boards. Required except for boards and codes.' },
  revision: { ...text, description: 'Exact revision from read. Required for create, update, link and place.' },
  id: { ...text, description: 'Target ID for update. New ID for create, link or place. Repeated IDs fail.' },
  metacode: { type: 'string', enum: [...canvasCodes] },
  set: { type: 'string', enum: Object.keys(codeSets) },
  custom: { ...text, description: 'Comma-separated capture suggestions. Use instead of set.' },
  query: { ...text, description: 'search returns matches. filter changes the open view, empty string clears it.' },
  label: text, from: text, to: text, direction: { type: 'string', enum: ['from-to', 'both'] },
  source_board: { ...text, description: 'Configured source ID for a text snapshot on another board.' },
  source_node: text, x: { type: 'number' }, y: { type: 'number' },
};

export const canvasTool: Tool = {
  name: 'canvas',
  description: 'List boards and codes, then read a board. Capture sets a session default metacode until stop or a board switch. Create a topic with label, update by id, link from and to IDs with direction and label, or place a snapshot by source_board, source_node, new id, x and y. Supply stable new IDs for retries.',
  inputSchema: { type: 'object', properties: fields, required: ['command'], additionalProperties: false },
};

// The MCP caller supplies opaque board IDs, never paths, command-line switches or executable text.
export function runCanvasTool(session: CanvasSession, args: Record<string, unknown>) {
  const { command, board, ...options } = args;
  if (typeof command !== 'string' || !actions.includes(command)) throw new Error('Unknown canvas command');
  if (command === 'codes' || command === 'boards') {
    if (Object.keys(args).length !== 1) throw new Error('Unexpected canvas arguments');
    return runCli([command], session);
  }
  if (typeof board !== 'string') throw new Error('Missing board ID');
  const argv = [command, '--board=' + session.boardPath(board)];
  for (const [key, value] of Object.entries(options)) {
    if (!Object.prototype.hasOwnProperty.call(fields, key)) throw new Error('Unexpected canvas field');
    if (key === 'x' || key === 'y') {
      if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('Invalid coordinate');
    } else if (typeof value !== 'string') throw new Error('Expected string');
    if (key !== 'query' && !(key === 'id' && command === 'update'))
      argv.push('--' + key.replace('_', '-') + '=' + value);
  }
  if (command === 'link' && args.direction === undefined) throw new Error('Missing direction');
  if (command === 'update') {
    if (typeof args.id !== 'string') throw new Error('Missing node ID');
    argv.push('--', args.id);
  }
  if (command === 'search' || command === 'filter') {
    if (typeof args.query !== 'string') throw new Error('Missing query');
    argv.push('--', args.query);
  } else if (args.query !== undefined) throw new Error('Unexpected query');
  return runCli(argv, session);
}
