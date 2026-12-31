import type { Node, Edge, MarkerType } from '@xyflow/react';
import type { JSONCanvas, JSONCanvasNode, JSONCanvasEdge, SOVERNNodeData, ArtifactNodeData, CanvasOrigin, CanvasDirection, CanvasTopic } from '../types/index.js';
import { isCanvasCode } from '../shared/canvasCodes.js';
import { isKnownMark } from './evidenceMarks.js';

// This module also runs in the MCP process, without a React runtime.
const arrow = () => ({ type: 'arrowclosed' as MarkerType.ArrowClosed, width: 16, height: 16 });
const isDirection = (value: unknown): value is CanvasDirection => value === 'from-to' || value === 'both';

function readTopic(metacode: unknown, source: unknown): CanvasTopic {
  const topic: CanvasTopic = {};
  if (isCanvasCode(metacode)) topic.metacode = metacode;
  if (source && typeof source === 'object' && !Array.isArray(source)) {
    const { board, node } = source as Partial<CanvasOrigin>;
    if (typeof board === 'string' && board.trim() && typeof node === 'string' && node.trim()) {
      topic.origin = { board, node };
    }
  }
  return topic;
}

function topicMetadata(data: CanvasTopic) {
  const { metacode, origin } = readTopic(data.metacode, data.origin);
  return {
    ...(metacode && { 'sovern:metacode': metacode }),
    ...(origin && { 'sovern:origin': origin }),
  };
}

// Keep foreign fields separate so removing a known mark or metacode cannot
// bring it back from an older copy of the metadata on the next save.
function foreignMetadata(metadata: Record<string, unknown> | undefined, known: string[]) {
  if (!metadata) return {};
  const extra = Object.fromEntries(Object.entries(metadata).filter(([key]) => !known.includes(key)));
  return Object.keys(extra).length ? { canvasMetadata: extra } : {};
}

const topicKeys = ['sovern:metacode', 'sovern:origin'];
const artifactKeys = ['artifactId', 'code', 'name', 'variantGroup', 'status', 'projectDir'];
const nodeKeys = [...topicKeys, 'sovern:mark', 'mm:shape', 'mm:step', 'mm:note',
  'sovern:layer', 'sovern:status', 'sovern:budget', 'sovern:agent', 'sovern:dates',
  'sovern:impact', 'sovern:urgency', 'sovern:created', 'feedback'];

/**
 * Converts React Flow nodes and edges to Obsidian-compatible JSON Canvas format.
 * Accepts both 'sovern'/'shape' nodes (SOVERNNodeData) and 'artifact' nodes
 * (ArtifactNodeData) — the latter are typed loosely here since the store's
 * node array is still declared as Node<SOVERNNodeData>[] at the call sites.
 */
export const toJSONCanvas = (nodes: Node<SOVERNNodeData>[], edges: Edge[]): JSONCanvas => {
  const canvasNodes: JSONCanvasNode[] = nodes.map((node) => {
    const original = node.data.canvasFields;
    const geometry = {
      id: node.id,
      x: Math.round(node.position.x),
      y: Math.round(node.position.y),
      width: node.measured?.width || original?.width || 150,
      height: node.measured?.height || original?.height || 60,
    };
    if ((node.type as string) === 'artifact') {
      const data = node.data as unknown as ArtifactNodeData;
      const artifactMeta: Record<string, unknown> = {
        ...node.data.artifactFields,
        artifactId: data.artifactId,
        code: data.code,
      };
      if (data.name !== undefined) artifactMeta.name = data.name;
      if (data.variantGroup !== undefined) artifactMeta.variantGroup = data.variantGroup;
      if (data.status !== undefined) artifactMeta.status = data.status;
      if (data.projectDir !== undefined) artifactMeta.projectDir = data.projectDir;
      return {
        ...original,
        ...geometry,
        type: 'text',
        ...(typeof data.color === 'string' && { color: data.color }),
        text: data.name ?? 'Artifact',
        metadata: { ...node.data.canvasMetadata, 'mm:artifact': artifactMeta, ...topicMetadata(data) },
      };
    }
    const data = node.data as SOVERNNodeData;
    const canvasNode: JSONCanvasNode = {
      ...original,
      ...geometry,
      type: original?.type ?? 'text',
      ...(original?.type && original.type !== 'text' && !data.label ? {} : { text: data.label }),
      metadata: {
        ...data.canvasMetadata,
        ...topicMetadata(data),
        'sovern:layer': data.layer,
        'sovern:status': data.status,
        'sovern:budget': data.budget,
        'sovern:agent': data.agent,
        'sovern:dates': data.dates,
        'sovern:impact': data.impact,
        'sovern:urgency': data.urgency,
        'sovern:created': data.created,
        feedback: data.feedback,
      },
    };
    if (data.shape) canvasNode.metadata!['mm:shape'] = data.shape;
    if (typeof data.step === 'number') canvasNode.metadata!['mm:step'] = data.step;
    if (typeof data.note === 'string' && data.note) canvasNode.metadata!['mm:note'] = data.note;
    if (data.color) canvasNode.color = data.color;
    if (isKnownMark(data.mark)) canvasNode.metadata!['sovern:mark'] = data.mark;
    return canvasNode;
  });

  const canvasEdges: JSONCanvasEdge[] = edges.map((edge) => {
    const mark = (edge.data as Record<string, unknown> | undefined)?.mark;
    const canvasEdge: JSONCanvasEdge = {
      ...edge.data?.canvasFields as Partial<JSONCanvasEdge>,
      id: edge.id,
      fromNode: edge.source,
      toNode: edge.target,
      label: edge.label as string,
    };
    if (edge.data?.canvasMetadata) canvasEdge.metadata = { ...edge.data.canvasMetadata as Record<string, unknown> };
    if (isKnownMark(mark)) canvasEdge.metadata = { ...canvasEdge.metadata, 'sovern:mark': mark };
    const direction = edge.data?.direction;
    if (isDirection(direction)) {
      canvasEdge.metadata = { ...canvasEdge.metadata, 'sovern:direction': direction };
    }
    return canvasEdge;
  });

  return {
    nodes: canvasNodes,
    edges: canvasEdges,
  };
};

/**
 * Converts Obsidian JSON Canvas data back to React Flow nodes and edges.
 * Artifact nodes are recognized via metadata['mm:artifact'] and returned with
 * type 'artifact' + ArtifactNodeData — cast through `as unknown as Node<SOVERNNodeData>`
 * since the store's node array type doesn't yet model the AppNode union.
 */
export const fromJSONCanvas = (canvas: JSONCanvas): { nodes: Node<SOVERNNodeData>[]; edges: Edge[] } => {
  const nodes: Node<SOVERNNodeData>[] = canvas.nodes.map((node) => {
    const topic = readTopic(node.metadata?.['sovern:metacode'], node.metadata?.['sovern:origin']);
    const { id, x, y, text, metadata, color, ...canvasFields } = node;
    const artifact = metadata?.['mm:artifact'];
    if (artifact) {
      const artifactFields = foreignMetadata(artifact, artifactKeys).canvasMetadata;
      const artifactNode = {
        id,
        type: 'artifact',
        position: { x, y },
        data: {
          ...topic,
          canvasFields,
          ...(color && { color }),
          ...(artifactFields && { artifactFields }),
          ...foreignMetadata(metadata, [...topicKeys, 'mm:artifact']),
          artifactId: artifact.artifactId,
          code: artifact.code,
          name: artifact.name,
          variantGroup: artifact.variantGroup,
          status: artifact.status ?? 'pending',
          projectDir: artifact.projectDir,
        } as ArtifactNodeData,
      };
      return artifactNode as unknown as Node<SOVERNNodeData>;
    }
    const rawMark = metadata?.['sovern:mark'];
    const mark = isKnownMark(rawMark) ? rawMark : undefined;
    const shape = metadata?.['mm:shape'];
    return {
      id,
      type: shape ? 'shape' : 'sovern',
      position: { x, y },
      data: {
        ...topic,
        canvasFields,
        ...foreignMetadata(metadata, nodeKeys),
        ...(shape && { shape }),
        label: text || '',
        layer: metadata?.['sovern:layer'] || 'projects',
        status: metadata?.['sovern:status'] || 'idle',
        budget: metadata?.['sovern:budget'],
        agent: metadata?.['sovern:agent'],
        dates: metadata?.['sovern:dates'],
        impact: metadata?.['sovern:impact'],
        urgency: metadata?.['sovern:urgency'],
        created: metadata?.['sovern:created'],
        feedback: metadata?.['feedback'],
        color,
        mark,
        step: typeof metadata?.['mm:step'] === 'number' ? metadata['mm:step'] : undefined,
        note: typeof metadata?.['mm:note'] === 'string' ? metadata['mm:note'] : undefined,
      },
    };
  });

  const edges: Edge[] = canvas.edges.map((edge) => {
    const rawMark = edge.metadata?.['sovern:mark'];
    const mark = isKnownMark(rawMark) ? rawMark : undefined;
    const rawDirection = edge.metadata?.['sovern:direction'];
    const direction = isDirection(rawDirection) ? rawDirection : undefined;
    const { id, fromNode, toNode, label, metadata, ...fields } = edge;
    const data = {
      ...foreignMetadata(metadata, ['sovern:mark', 'sovern:direction']),
      ...(Object.keys(fields).length && { canvasFields: fields }),
      ...(mark && { mark }),
      ...(direction && { direction }),
    };
    return {
      id,
      source: fromNode,
      target: toNode,
      label,
      ...(Object.keys(data).length ? { data } : {}),
      ...(direction && { markerEnd: arrow() }),
      ...(direction === 'both' && { markerStart: arrow() }),
    };
  });

  return { nodes, edges };
};
