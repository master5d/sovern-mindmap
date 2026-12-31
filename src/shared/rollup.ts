/** Directed graph shared by the editor and file-backed MCP. Only real nodes
 * can be visited. Preserve input edge order for the read_branch BFS tree. */
export function indexGraph<N extends { id: string }, E>(
  nodes: readonly N[],
  edges: readonly E[],
  endpoints: (edge: E) => [string, string],
) {
  const byId = new Map(nodes.map(n => [n.id, n]));
  const children = new Map<string, { target: string; edge: E }[]>();
  for (const edge of edges) {
    const [source, target] = endpoints(edge);
    if (!byId.has(source) || !byId.has(target)) continue;
    const links = children.get(source) ?? [];
    links.push({ target, edge });
    children.set(source, links);
  }

  // Set iteration also visits IDs appended during traversal, in insertion order.
  function visit(root: string, onNode: (node: N) => void, onTreeEdge?: (edge: E) => void) {
    if (!byId.has(root)) throw new Error(`Node not found: ${root}`);
    const seen = new Set([root]);
    for (const id of seen) {
      onNode(byId.get(id)!);
      for (const { target, edge } of children.get(id) ?? []) {
        if (seen.has(target)) continue;
        seen.add(target);
        onTreeEdge?.(edge);
      }
    }
  }

  function budget(root: string, getBudget: (node: N) => unknown) {
    let total = 0;
    visit(root, node => {
      const amount = getBudget(node);
      if (typeof amount === 'number' && Number.isFinite(amount)) total += amount;
    });
    return total;
  }
  return { visit, budget };
}
