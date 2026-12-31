import type { Node, Edge } from '@xyflow/react';
import type { SOVERNNodeData } from '../types/index.js';
import { indexGraph } from '../shared/rollup.js';

type PMNode = Node<SOVERNNodeData>;

function indexEditor(nodes: PMNode[], edges: Edge[]) {
  return indexGraph(nodes, edges.filter(e=>!e.data?.direction), e => [e.source, e.target]);
}

export const calculateBudgetRollup = (nodes: PMNode[], edges: Edge[]): PMNode[] => {
  const graph = indexEditor(nodes, edges);
  return nodes.map(node => ({
    ...node,
    data: { ...node.data, rollupBudget: graph.budget(node.id, n => n.data.budget) },
  }));
};

function dateOnly(timestamp: number) {
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString().slice(0, 10) : undefined;
}

export const calculateTimelineRollup = (nodes: PMNode[], edges: Edge[]): PMNode[] => {
  const graph = indexEditor(nodes, edges);
  return nodes.map(node => {
    let earliest = Infinity;
    let latest = -Infinity;
    graph.visit(node.id, n => {
      const dates = n.data.dates;
      if (dates?.start) {
        const start = Date.parse(dates.start);
        if (start < earliest) earliest = start;
      }
      if (dates?.end) {
        const end = Date.parse(dates.end);
        if (end > latest) latest = end;
      }
    });
    const rollupDates = { start: dateOnly(earliest), end: dateOnly(latest) };
    return { ...node, data: { ...node.data, rollupDates } };
  });
};
