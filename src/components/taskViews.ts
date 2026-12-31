import type { Node } from '@xyflow/react';
import type { SOVERNNodeData } from '../types';

export type TaskNode = Node<SOVERNNodeData>;

/** React Flow groups and area_* navigation hubs are not work items. */
export function taskNodes(nodes: Node[]): TaskNode[] {
  return nodes.filter((n): n is TaskNode =>
    n.type !== 'group' && n.type !== 'artifact' && !n.id.startsWith('area_')
    && typeof n.data.label === 'string',
  );
}

export function taskRange(node: TaskNode) {
  const { created, dates, rollupDates } = node.data;
  const timestamp = (iso?: string) => {
    const ms = Date.parse(iso ?? '');
    return Number.isFinite(ms) ? ms : undefined;
  };
  const creation = timestamp(created);
  if (node.id.startsWith('fb_') && creation !== undefined) return { start: creation, end: creation };
  const range = dates?.start || dates?.end ? dates : rollupDates;
  const start = timestamp(range?.start);
  const end = timestamp(range?.end);
  const anchor = start ?? end ?? creation;
  if (anchor === undefined || (end !== undefined && end < anchor)) return null;
  return { start: anchor, end: end ?? anchor };
}
