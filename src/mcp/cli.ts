import { randomUUID } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import type { JSONCanvas } from '../types/index.js';
import {
  calculateCanvasRollup, createCanvasNode, updateCanvasNode,
} from './canvasFileStore.js';
import { changeView, editBoard, modes, readBoard, readView, RevisionConflict, undoBoard } from './cliBoard.js';

const commands: Record<string, string[]> = {
  read: [], search: [], budget: [], focus: [], view: [],
  create: ['label', 'parent', 'layer', 'status', 'budget'],
  update: ['label', 'status', 'agent', 'budget'],
  delete: ['cascade'], link: ['from', 'to', 'label'],
  'update-link': ['from', 'to', 'label'], unlink: [], undo: [],
};

function required(value: string | undefined, field: string): string {
  if (!value?.trim()) throw new Error('Missing ' + field);
  return value;
}

function nodeById(canvas: JSONCanvas, id: string) {
  const matches = canvas.nodes.filter(node => node.id === id);
  if (matches.length !== 1) throw new Error('Expected one node with ID ' + id);
  return matches[0];
}

export function runCli([cmd, ...args]: string[]) {
  if (!Object.prototype.hasOwnProperty.call(commands, cmd)) {
    throw new Error('Expected command: ' + Object.keys(commands).join(', '));
  }
  const string = { type: 'string' } as const;
  const { positionals, values, tokens } = parseArgs({
    args, allowPositionals: true, tokens: true, options: {
      board: string, revision: string, label: string, layer: string, parent: string,
      status: string, agent: string, budget: string, from: string, to: string, cascade: { type: 'boolean' },
    },
  });
  const allowed = new Set(['board', 'revision', ...commands[cmd]]);
  for (const token of tokens) {
    if (token.kind === 'option' && !allowed.delete(token.name)) {
      throw new Error('Unexpected or repeated option: --' + token.name);
    }
  }
  const needsId = !['read', 'create', 'link', 'undo'].includes(cmd);
  if (positionals.length !== Number(needsId)) throw new Error('Wrong argument count for ' + cmd);
  const id = needsId ? required(positionals[0], 'target') : '';
  const path = realpathSync(required(values.board, '--board'));
  if (cmd === 'view') {
    const mode = modes.find(item => item === (id === 'map' ? 'mindmap' : id));
    if (!mode) throw new Error('Expected mode: ' + modes.join(', '));
    return { ok: true, ...changeView(path, { mode }, 'View: ' + mode, values.revision) };
  }
  if (cmd === 'focus') return { ok: true, ...changeView(path, { focus: id }, 'Focus: ' + id, values.revision) };
  if (['read', 'search', 'budget'].includes(cmd)) {
    const { canvas, revision } = readBoard(path);
    if (values.revision !== undefined && values.revision !== revision) throw new RevisionConflict(revision);
    if (cmd === 'read') return { ok: true, revision, canvas, view: readView(path) };
    if (cmd === 'search') {
      const result = canvas.nodes.filter(node =>
        node.id === id || node.text?.toLowerCase().includes(id.toLowerCase()));
      return { ok: true, revision, result };
    }
    nodeById(canvas, id);
    return { ok: true, revision, result: calculateCanvasRollup(canvas, id) };
  }
  const expected = required(values.revision, '--revision');
  if (cmd === 'undo') return { ok: true, revision: undoBoard(path, expected).revision, result: cmd };
  const { label, agent, status, parent, layer = 'projects' } = values;
  const budget = values.budget === undefined ? undefined : Number(required(values.budget, '--budget'));
  if (budget !== undefined && (!Number.isFinite(budget) || budget < 0)) throw new Error('Invalid budget');
  const { revision, result } = editBoard(path, expected, canvas => {
    if (cmd === 'create') {
      if (parent !== undefined) nodeById(canvas, required(parent, '--parent'));
      return createCanvasNode(canvas, { label: required(label, '--label'), layer, parentId: parent, status, budget });
    }
    if (cmd === 'update') {
      nodeById(canvas, id);
      if (label !== undefined) required(label, '--label');
      if ([label, status, agent, budget].every(field => field === undefined)) throw new Error('Empty update');
      return updateCanvasNode(canvas, id, { label, status, agent, budget });
    }
    if (cmd === 'delete') {
      const node = nodeById(canvas, id);
      const kept = canvas.edges.filter(edge => edge.fromNode !== id && edge.toNode !== id);
      const count = canvas.edges.length - kept.length;
      if (count && !values.cascade) throw new Error('Use --cascade to also remove ' + count + ' incident edges');
      canvas.edges = kept;
      canvas.nodes.splice(canvas.nodes.indexOf(node), 1);
      return { id, removedEdges: count };
    }
    const matches = canvas.edges.filter(edge => edge.id === id);
    if (cmd !== 'link' && matches.length !== 1) throw new Error('Expected one edge with ID ' + id);
    const edge = matches[0];
    if (cmd === 'unlink') {
      canvas.edges.splice(canvas.edges.indexOf(edge), 1);
      return { id };
    }
    if (cmd === 'update-link' && [label, values.from, values.to].every(field => field === undefined)) {
      throw new Error('Empty link update');
    }
    const fromNode = nodeById(canvas, required(values.from ?? edge?.fromNode, '--from')).id;
    const toNode = nodeById(canvas, required(values.to ?? edge?.toNode, '--to')).id;
    if (fromNode === toNode) throw new Error('Self-link');
    const link = cmd === 'link' ? { id: randomUUID(), fromNode, toNode } : edge;
    Object.assign(link, { fromNode, toNode }, label === undefined ? {} : { label });
    if (cmd === 'link') canvas.edges.push(link);
    return link;
  });
  return { ok: true, revision, result };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify(runCli(process.argv.slice(2))));
  } catch (error) {
    console.log(JSON.stringify({
      ok: false, error: error instanceof Error ? error.message : String(error),
      revision: error instanceof RevisionConflict ? error.revision : undefined,
    }));
    process.exitCode = 1;
  }
}
