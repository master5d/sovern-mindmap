import {
  Node as RFNode,
  Edge as RFEdge
} from '@xyflow/react';
import type { CanvasCode } from './canvasCodes.js';

export type CanvasOrigin = { board: string; node: string };
export type CanvasDirection = 'from-to' | 'both';

export interface CanvasTopic {
  metacode?: CanvasCode;
  origin?: CanvasOrigin;
}

export type SOVERNLayer =
  | 'human'
  | 'boss'
  | 'skills'
  | 'coding'
  | 'gateway'
  | 'memory'
  | 'tools'
  | 'observability'
  | 'hosting'
  | 'projects'
  | 'lms'
  | 'blog'
  | 'hub'
  | 'mentor'
  | 'workers'
  | 'course'
  | 'infra';

export type NodeStatus = 'pending' | 'active' | 'done' | 'blocked' | 'idle';

export const SHAPE_KINDS = [
  'rectangle', 'rounded', 'decision', 'terminal', 'note',
  'cylinder', 'ellipse', 'parallelogram', 'hexagon', 'cloud', 'actor', 'document',
  'server', 'gpu', 'workstation', 'laptop', 'storage',
  'router', 'switch', 'firewall', 'wifi',
  'model', 'agent', 'vector-store', 'gateway', 'container',
  'aws', 'azure', 'gcp',
] as const;
export type ShapeKind = (typeof SHAPE_KINDS)[number];

/** Shape kinds rendered as all-caps acronyms rather than sentence-case. */
const SHAPE_ACRONYMS = new Set<ShapeKind>(['gpu', 'aws', 'gcp']);

/** Shape kind → human label: acronyms upper-cased; otherwise hyphens→spaces + sentence-case. e.g. 'aws'→'AWS', 'vector-store'→'Vector store'. */
export function humanizeShape(kind: ShapeKind): string {
  if (SHAPE_ACRONYMS.has(kind)) return kind.toUpperCase();
  const s = kind.replace(/-/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export interface SOVERNNodeData extends CanvasTopic {
  label: string;
  layer: SOVERNLayer;
  status: NodeStatus;
  budget?: number;
  rollupBudget?: number;
  dates?: {
    start?: string;
    end?: string;
  };
  rollupDates?: {
    start?: string;
    end?: string;
  };
  agent?: string;
  impact?: number;   // 1-10, Priority Matrix Y
  urgency?: number;  // 1-10, Priority Matrix X
  created?: string;  // ISO-дата создания тикета (timeline)
  color?: string;
  mark?: string;
  shape?: ShapeKind;
  step?: number;   // 1-based walkthrough order (Learn mode); absent → BFS fallback
  note?: string;   // narration shown when this node is the current Learn step
  __current?: boolean; // display-only: marks the current Learn step node; never persisted
  feedback?: Record<string, any>;
  [key: string]: any; // sovern:* metadata
}

/** Вайб-чек скриншота против центра мудборда (taste_mood check): прибор, не судья — решает владелец. */
export interface ArtifactVibe {
  ts: string;
  verdict: 'inside' | 'edge' | 'outside';
  dist: number;
  radius_p90: number;
  ref: string;
  view: string;
}

export interface ArtifactNodeData extends CanvasTopic {
  artifactId: string;          // = inbox id
  code: string;
  name?: string;
  variantGroup?: string;
  status?: 'pending' | 'approved' | 'rejected';
  projectDir?: string;         // абсолютный путь проекта для экспорта
  vibe?: ArtifactVibe;         // последний вайб-чек (журнал artifact-vibe.jsonl)
  [key: string]: unknown;      // требование Node<T> в @xyflow/react 12
}

// Correctly extend React Flow Node type
export type SOVERNNode = RFNode<SOVERNNodeData, 'sovern'>;
export type ArtifactNode = RFNode<ArtifactNodeData, 'artifact'>;
export type AppNode = SOVERNNode | ArtifactNode;
export type SOVERNEdge = RFEdge;

export interface JSONCanvasNode {
  id: string;
  type: 'text' | 'file' | 'link' | 'group';
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string;
  text?: string;
  file?: string;
  url?: string;
  metadata?: Record<string, any> & {
    'sovern:metacode'?: CanvasCode;
    'sovern:origin'?: CanvasOrigin;
  };
}

export interface JSONCanvasEdge {
  id: string;
  fromNode: string;
  fromSide?: 'top' | 'right' | 'bottom' | 'left';
  toNode: string;
  toSide?: 'top' | 'right' | 'bottom' | 'left';
  label?: string;
  metadata?: Record<string, any> & { 'sovern:direction'?: CanvasDirection };
}

export interface JSONCanvas {
  nodes: JSONCanvasNode[];
  edges: JSONCanvasEdge[];

  metadata?: Record<string, unknown>;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}
