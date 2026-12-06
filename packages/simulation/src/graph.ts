import type { Topology, TopologyEdge, TopologyNode } from "@signalforge/shared";

export interface GraphIndex {
  nodes: Map<string, TopologyNode>;
  edges: Map<string, TopologyEdge>;
  outgoing: Map<string, TopologyEdge[]>;
  incoming: Map<string, TopologyEdge[]>;
  /** Kahn topological order. Empty for a cyclic graph. */
  order: string[];
  /** One representative cycle (node ids, last repeats first) when the graph is cyclic. */
  cycle: string[] | null;
}

export class GraphError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GraphError";
  }
}

function buildAdjacency(topology: Topology): {
  nodes: Map<string, TopologyNode>;
  edges: Map<string, TopologyEdge>;
  outgoing: Map<string, TopologyEdge[]>;
  incoming: Map<string, TopologyEdge[]>;
} {
  const nodes = new Map<string, TopologyNode>();
  const edges = new Map<string, TopologyEdge>();
  const outgoing = new Map<string, TopologyEdge[]>();
  const incoming = new Map<string, TopologyEdge[]>();

  for (const node of topology.nodes) {
    if (nodes.has(node.id)) throw new GraphError(`Duplicate node id: ${node.id}`);
    nodes.set(node.id, node);
    outgoing.set(node.id, []);
    incoming.set(node.id, []);
  }

  for (const edge of topology.edges) {
    if (edges.has(edge.id)) throw new GraphError(`Duplicate edge id: ${edge.id}`);
    if (!nodes.has(edge.source))
      throw new GraphError(`Edge ${edge.id} references unknown source ${edge.source}`);
    if (!nodes.has(edge.target))
      throw new GraphError(`Edge ${edge.id} references unknown target ${edge.target}`);
    edges.set(edge.id, edge);
    outgoing.get(edge.source)?.push(edge);
    incoming.get(edge.target)?.push(edge);
  }

  return { nodes, edges, outgoing, incoming };
}

export function findDependencyCycle(nodes: string[], outgoing: Map<string, TopologyEdge[]>): string[] | null {
  const color = new Map<string, 0 | 1 | 2>();
  for (const id of nodes) color.set(id, 0);
  const stack: string[] = [];

  const visit = (id: string): string[] | null => {
    color.set(id, 1);
    stack.push(id);
    for (const edge of outgoing.get(id) ?? []) {
      const state = color.get(edge.target) ?? 0;
      if (state === 1) {
        const start = stack.indexOf(edge.target);
        const cycle = start >= 0 ? stack.slice(start) : [edge.target];
        return [...cycle, edge.target];
      }
      if (state === 0) {
        const found = visit(edge.target);
        if (found) return found;
      }
    }
    stack.pop();
    color.set(id, 2);
    return null;
  };

  for (const id of nodes) {
    if ((color.get(id) ?? 0) === 0) {
      const found = visit(id);
      if (found) return found;
    }
  }
  return null;
}

export function buildGraph(topology: Topology): GraphIndex {
  const { nodes, edges, outgoing, incoming } = buildAdjacency(topology);
  const indegree = new Map<string, number>();
  for (const id of nodes.keys()) indegree.set(id, 0);
  for (const edge of edges.values()) {
    indegree.set(edge.target, (indegree.get(edge.target) ?? 0) + 1);
  }

  const ready: string[] = [];
  for (const id of nodes.keys()) {
    if ((indegree.get(id) ?? 0) === 0) ready.push(id);
  }

  const order: string[] = [];
  // Index-based cursor avoids O(n^2) Array.shift on large topologies.
  for (let cursor = 0; cursor < ready.length; cursor++) {
    const id = ready[cursor];
    if (!id) continue;
    order.push(id);
    for (const edge of outgoing.get(id) ?? []) {
      const next = (indegree.get(edge.target) ?? 0) - 1;
      indegree.set(edge.target, next);
      if (next === 0) ready.push(edge.target);
    }
  }

  const cycle = order.length === nodes.size ? null : findDependencyCycle([...nodes.keys()], outgoing);
  return { nodes, edges, outgoing, incoming, order: cycle ? [] : order, cycle };
}

/** All nodes that (transitively) call one of the given nodes. */
export function findUpstreamDependents(topology: Topology, nodeIds: readonly string[]): string[] {
  const { incoming } = buildAdjacency(topology);
  const seen = new Set<string>();
  const queue = [...nodeIds];
  while (queue.length > 0) {
    const id = queue.shift();
    if (!id) continue;
    for (const edge of incoming.get(id) ?? []) {
      if (!seen.has(edge.source)) {
        seen.add(edge.source);
        queue.push(edge.source);
      }
    }
  }
  return [...seen];
}

/** Longest dependency chain in the graph, used by validation warnings. */
export function longestPathLength(graph: GraphIndex): number {
  const depth = new Map<string, number>();
  let max = 0;
  for (const id of graph.order) {
    const current = depth.get(id) ?? 0;
    max = Math.max(max, current);
    for (const edge of graph.outgoing.get(id) ?? []) {
      depth.set(edge.target, Math.max(depth.get(edge.target) ?? 0, current + 1));
    }
  }
  return max;
}
