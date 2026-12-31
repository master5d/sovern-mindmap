import { realpathSync } from 'node:fs';
import { basename } from 'node:path';
import { canvasCodes, codeSets, isCanvasCode, type CanvasCode } from '../shared/canvasCodes.js';
import { boardSourceId, resolveBoardPaths } from './boardSources.js';
import type { JSONCanvas, JSONCanvasNode } from '../types/index.js';
import { readBoard } from './cliBoard.js';

export function nodeById(canvas: JSONCanvas, id: string) {
  const matches = canvas.nodes.filter(node => node.id === id);
  if (matches.length !== 1) throw new Error('Expected one node with ID ' + id);
  return matches[0];
}

export function requireCode(value: string) {
  if (!isCanvasCode(value)) throw new Error('Unknown metacode');
  return value;
}

export function topicCode(node: JSONCanvasNode) {
  const code = node.metadata?.['sovern:metacode'];
  return isCanvasCode(code) ? code : undefined;
}

export function coordinates(x?: string, y?: string) {
  if (!x?.trim() || !y?.trim() || !Number.isFinite(Number(x)) || !Number.isFinite(Number(y)))
    throw new Error('Expected finite --x and --y');
  return { x: Number(x), y: Number(y) };
}

interface Capture {
  set: string;
  codes: readonly CanvasCode[];
  metacode?: CanvasCode;
}

// Owned by one CLI stream or MCP server. Never persist capture preferences on a shared board.
export class CanvasSession {
  private activePath?: string;
  capture?: Capture;
  constructor(private readonly paths = resolveBoardPaths().paths) {}

  boards() {
    return this.paths.map(path => ({ id: boardSourceId(path), name: basename(path) }));
  }

  boardPath(id: string) {
    const matches = this.paths.filter(p => boardSourceId(p) === id);
    if (matches.length !== 1) throw new Error('Unknown or ambiguous board ID');
    return realpathSync(matches[0]);
  }

  select(path: string) {
    if (this.activePath !== path) this.capture = undefined;
    this.activePath = path;
  }

  start(set?: string, custom?: string, metacode?: string) {
    if (set !== undefined && custom !== undefined) throw new Error('Choose --set or --custom');
    if (set !== undefined && !Object.prototype.hasOwnProperty.call(codeSets, set)) throw new Error('Unknown set');
    const codes = custom !== undefined
      ? [...new Set(custom.split(',').map(code => requireCode(code.trim())))]
      : set === undefined ? canvasCodes : codeSets[set];
    if (metacode !== undefined && !codes.includes(requireCode(metacode)))
      throw new Error('Default metacode outside selected set');
    this.capture = { set: custom === undefined ? set ?? 'all' : 'custom', codes,
      metacode: metacode === undefined ? undefined : requireCode(metacode) };
    return this.capture;
  }

  place(canvas: JSONCanvas, target: string, id: string, board: string, node: string, at: { x: number; y: number }) {
    const source = this.boardPath(board);
    if (source === target) throw new Error('Choose a different source board');
    if (canvas.nodes.some(n => n.id === id)) throw new Error('Duplicate node ID');
    if (canvas.nodes.some(n => {
      const origin = n.metadata?.['sovern:origin'];
      return origin?.board === board && origin.node === node;
    })) throw new Error('Topic already placed on this board');
    const original = nodeById(readBoard(source).canvas, node);
    if (original.type !== 'text' || typeof original.text !== 'string')
      throw new Error('Only text topics can be placed');
    // A reference carries topic content, never executable metadata, budgets, files or upstream links.
    const copy: JSONCanvasNode = {
      id, type: 'text', text: original.text, ...at, width: original.width, height: original.height,
      metadata: { 'sovern:origin': { board, node }, 'sovern:metacode': topicCode(original) ?? 'wildcard' },
    };
    canvas.nodes.push(copy);
    return copy;
  }
}
