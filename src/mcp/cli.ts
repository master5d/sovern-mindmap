import { randomUUID } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline';
import type { JSONCanvasEdge } from '../types/index.js';
import { canvasCodes, codeSets, matchesTopic, resolveCode } from '../shared/canvasCodes.js';
import { CanvasSession, coordinates, nodeById, requireCode, topicCode } from './canvasSession.js';
import {
  calculateCanvasRollup, createCanvasNode, updateCanvasNode,
} from './canvasFileStore.js';
import { changeView, editBoard, modes, readBoard, readView, RevisionConflict, undoBoard } from './cliBoard.js';

const commands: Record<string, string[]> = {
  filter: ['clear'], codes: [], boards: [], capture: ['set', 'custom', 'metacode'], stop: [],
  place: ['id', 'source-board', 'source-node', 'x', 'y'],
  read: ['metacode'], search: ['metacode'], budget: [], focus: [], view: [],
  create: ['id', 'metacode', 'x', 'y', 'label', 'parent', 'layer', 'status', 'budget'],
  update: ['metacode', 'label', 'status', 'agent', 'budget'],
  delete: ['cascade'], link: ['id', 'from', 'to', 'label', 'direction'],
  'update-link': ['from', 'to', 'label'], unlink: [], undo: [],
};

function required(value: string | undefined, field: string): string {
  if (!value?.trim()) throw new Error('Missing ' + field);
  return value;
}

export function runCli([cmd, ...args]: string[], session?: CanvasSession) {
  const context = session ?? new CanvasSession();
  if (!Object.prototype.hasOwnProperty.call(commands, cmd)) {
    throw new Error('Expected command: ' + Object.keys(commands).join(', '));
  }
  // parseArgs otherwise interprets negative canvas coordinates as option names.
  for (let i = 0; i < args.length && args[i] !== '--'; i++) {
    if ((args[i] === '--x' || args[i] === '--y') && args[i + 1]?.startsWith('-') && Number.isFinite(Number(args[i + 1])))
      args.splice(i, 2, args[i] + '=' + args[i + 1]);
  }
  const string = { type: 'string' } as const;
  const { positionals, values, tokens } = parseArgs({
    args, allowPositionals: true, tokens: true, options: {
      clear: { type: 'boolean' }, id: string, metacode: string, direction: string, x: string, y: string, set: string, custom: string,
      'source-board': string, 'source-node': string, board: string, revision: string, label: string, layer: string, parent: string,
      status: string, agent: string, budget: string, from: string, to: string, cascade: { type: 'boolean' },
    },
  });
  const allowed = new Set(['board', 'revision', ...commands[cmd]]);
  for (const token of tokens) {
    if (token.kind === 'option' && !allowed.delete(token.name)) {
      throw new Error('Unexpected or repeated option: --' + token.name);
    }
  }
  if (cmd === 'codes' || cmd === 'boards') {
    if (args.length) throw new Error('Unexpected arguments for ' + cmd);
    return cmd === 'codes' ? { ok: true, codes: canvasCodes, sets: codeSets } : { ok: true, boards: context.boards() };
  }
  const needsId = !values.clear && !['capture', 'stop', 'place', 'read', 'create', 'link', 'undo'].includes(cmd);
  if (positionals.length !== Number(needsId)) throw new Error('Wrong argument count for ' + cmd);
  const id = needsId ? cmd === 'filter' ? positionals[0] : required(positionals[0], 'target') : '';
  const path = realpathSync(required(values.board, '--board'));
  context.select(path);
  const code = values.metacode === undefined ? undefined : requireCode(values.metacode);
  const newId = values.id === undefined ? undefined : required(values.id, '--id');
  if (cmd === 'capture' || cmd === 'stop') {
    if (!session) throw new Error('Use session for capture and stop');
    const { revision } = readBoard(path);
    if (values.revision !== undefined && values.revision !== revision) throw new RevisionConflict(revision);
    if (cmd === 'stop') session.capture = undefined;
    else session.start(values.set, values.custom, code);
    return { ok: true, revision, capture: session.capture ?? null };
  }
  if (cmd === 'filter') return { ok: true, ...changeView(path, { mode: 'mindmap', query: id }, id ? 'Filter: ' + id : 'Clear filter', values.revision) };
  if (cmd === 'view') {
    const mode = modes.find(item => item === (id === 'map' ? 'mindmap' : id));
    if (!mode) throw new Error('Expected mode: ' + modes.join(', '));
    return { ok: true, ...changeView(path, { mode }, 'View: ' + mode, values.revision) };
  }
  if (cmd === 'focus') return { ok: true, ...changeView(path, { focus: id, query: '' }, 'Focus: ' + id, values.revision) };
  if (['read', 'search', 'budget'].includes(cmd)) {
    const { canvas, revision } = readBoard(path);
    if (values.revision !== undefined && values.revision !== revision) throw new RevisionConflict(revision);
    if (cmd === 'read' && code === undefined)
      return { ok: true, revision, canvas, view: readView(path), capture: context.capture ?? null };
    if (cmd === 'search' || cmd === 'read') {
      const result = canvas.nodes.filter(node =>
        (code === undefined || topicCode(node) === code)
        && (cmd === 'read' || node.id === id || matchesTopic(node.text ?? '', topicCode(node), id)));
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
    if (cmd === 'place') {
      return context.place(canvas, path, required(newId, '--id'), required(values['source-board'], '--source-board'),
        required(values['source-node'], '--source-node'), coordinates(values.x, values.y));
    }
    if (cmd === 'create') {
      if (parent !== undefined) nodeById(canvas, required(parent, '--parent'));
      const topic = resolveCode(required(label, '--label'), code, context.capture?.metacode);
      const node = createCanvasNode(canvas, { id: newId, label: topic.label, layer, parentId: parent, status, budget });
      node.metadata!['sovern:metacode'] = topic.metacode;
      // The editor preserves topic positions. The legacy writer picks random coordinates.
      // Use one free row below the current board when the caller supplied no location.
      if (values.x === undefined && values.y === undefined) {
        const anchor = parent ? nodeById(canvas, parent) : undefined;
        node.x = anchor?.x ?? 0;
        node.y = canvas.nodes.reduce((y, other) => other.id === node.id ? y :
          Math.max(y,other.y + Math.max(other.height,120) + 48), 0);
      }
      if (values.x !== undefined || values.y !== undefined) Object.assign(node, coordinates(values.x, values.y));
      return node;
    }
    if (cmd === 'update') {
      nodeById(canvas, id);
      if (label !== undefined) required(label, '--label');
      if ([label, code, status, agent, budget].every(field => field === undefined)) throw new Error('Empty update');
      const node = updateCanvasNode(canvas, id, { label, status, agent, budget });
      if (code !== undefined) node.metadata!['sovern:metacode'] = code;
      return node;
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
    const link: JSONCanvasEdge = cmd === 'link' ? { id: newId ?? randomUUID(), fromNode, toNode } : edge;
    if (cmd === 'link' && canvas.edges.some(e => e.id === link.id)) throw new Error('Duplicate edge ID');
    if (values.direction !== undefined) {
      if (values.direction !== 'from-to' && values.direction !== 'both') throw new Error('Invalid direction');
      link.metadata = { 'sovern:direction': values.direction };
    }
    if (link.metadata?.['sovern:direction']) required(label ?? link.label, '--label');
    Object.assign(link, { fromNode, toNode }, label === undefined ? {} : { label });
    if (cmd === 'link') canvas.edges.push(link);
    return link;
  });
  return { ok: true, revision, result };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2);
  const report = (error: unknown) => {
    console.log(JSON.stringify({
      ok: false, error: error instanceof Error ? error.message : String(error),
      revision: error instanceof RevisionConflict ? error.revision : undefined,
    }));
    process.exitCode = 1;
  };
  if (argv.length === 1 && argv[0] === 'session') {
    const session = new CanvasSession();
    const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
    for await (const line of lines) {
      try {
        const args = JSON.parse(line);
        if (!Array.isArray(args) || !args.every(value => typeof value === 'string')) throw new Error('Expected argv array');
        console.log(JSON.stringify(runCli(args, session)));
      } catch (error) { report(error); }
    }
  } else {
    try { console.log(JSON.stringify(runCli(argv))); } catch (error) { report(error); }
  }
}
