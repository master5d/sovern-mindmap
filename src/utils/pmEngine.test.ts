import { expect, it } from 'vitest';
import type { Node } from '@xyflow/react';
import type { SOVERNNodeData } from '../types';
import { calculateCanvasRollup } from '../mcp/canvasFileStore';
import { calculateBudgetRollup, calculateTimelineRollup } from './pmEngine';

function graph(pairs: string[]) {
  const nodes: Node<SOVERNNodeData>[] = ['A', 'B', 'C', 'D'].map((id, i) => ({
    id, position: { x: 0, y: 0 },
    data: {
      label: id, layer: 'human', status: 'idle', budget: 2 ** i,
      dates: { start: '2026-04-0' + (4 - i), end: '2026-05-0' + (i + 1) },
    },
  }));
  const edges = pairs.map(([source, target], i) => ({ id: String(i), source, target }));
  const canvas = {
    nodes: nodes.map(({ id, data }) => ({
      id, type: 'text' as const, x: 0, y: 0, width: 1, height: 1,
      metadata: { 'sovern:budget': data.budget },
    })),
    edges: edges.map(({ id, source, target }) => ({ id, fromNode: source, toNode: target })),
  };
  return { nodes, edges, canvas };
}

it.each([
  { scenario: 'diamond with a parallel edge', pairs: ['AB', 'AC', 'BD', 'CD', 'CD'], totals: [15, 10, 12, 8] },
  { scenario: 'cycle and a self-loop', pairs: ['AB', 'BA', 'BB', 'BD'], totals: [11, 11, 4, 8] },
  { scenario: 'missing intermediate node', pairs: ['AX', 'XD'], totals: [1, 2, 4, 8] },
])('counts each reachable node once per root in UI and MCP: $scenario', ({ pairs, totals }) => {
  const { nodes, edges, canvas } = graph(pairs);
  expect(calculateBudgetRollup(nodes, edges).map(n => n.data.rollupBudget)).toEqual(totals);
  expect(nodes.map(n => calculateCanvasRollup(canvas, n.id))).toEqual(totals);
});

it('rolls up dates on a cycle and its descendants without reaching disconnected nodes', () => {
  const { nodes, edges } = graph(['AB', 'BA', 'BC']);
  const results = calculateTimelineRollup(nodes, edges);
  expect(results[0].data.rollupDates).toEqual({ start: '2026-04-02', end: '2026-05-03' });
  expect(results[1].data.rollupDates).toEqual(results[0].data.rollupDates);
  expect(results[3].data.rollupDates).toEqual(nodes[3].data.dates);
});
