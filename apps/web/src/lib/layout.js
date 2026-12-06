/** Layered left-to-right layout. Cycles fall back to a stable grid instead of throwing. */
export function autoLayout(scenario) {
  const nodes = scenario.topology.nodes;
  const edges = scenario.topology.edges;
  if (nodes.length === 0) return [];
  const ids = new Set(nodes.map((node) => node.id));
  const outgoing = new Map(nodes.map((node) => [node.id, []]));
  const indegree = new Map(nodes.map((node) => [node.id, 0]));
  for (const edge of edges) {
    if (!ids.has(edge.source) || !ids.has(edge.target)) continue;
    outgoing.get(edge.source).push(edge.target);
    indegree.set(edge.target, (indegree.get(edge.target) ?? 0) + 1);
  }

  const queue = nodes.filter((node) => (indegree.get(node.id) ?? 0) === 0).map((node) => node.id);
  const order = [];
  const layer = new Map(nodes.map((node) => [node.id, 0]));
  while (queue.length > 0) {
    const id = queue.shift();
    order.push(id);
    for (const target of outgoing.get(id) ?? []) {
      layer.set(target, Math.max(layer.get(target) ?? 0, (layer.get(id) ?? 0) + 1));
      const remaining = (indegree.get(target) ?? 1) - 1;
      indegree.set(target, remaining);
      if (remaining === 0) queue.push(target);
    }
  }

  if (order.length < nodes.length) {
    return nodes.map((node, index) => ({
      id: node.id,
      position: { x: 80 + (index % 4) * 260, y: 100 + Math.floor(index / 4) * 140 },
    }));
  }

  const groups = new Map();
  for (const node of nodes) {
    const key = layer.get(node.id) ?? 0;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(node.id);
  }
  const maxCount = Math.max(...[...groups.values()].map((group) => group.length));
  const positions = [];
  for (const [column, group] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
    const offset = (maxCount - group.length) / 2;
    group.forEach((id, index) => {
      positions.push({ id, position: { x: 80 + column * 280, y: 90 + (offset + index) * 128 } });
    });
  }
  return positions;
}
