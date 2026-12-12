/**
 * A graph's structure: connected components, a topological order and a minimum spanning forest
 * (Kruskal's, as networkx's default). Nodes are numbers 0 … n − 1. Pure.
 */

import type { Edge, Neighbour } from "./edge-list";

/** Each node's component, numbered from 1 in order of each component's first node. */
export function componentNumbers(adjacency: readonly (readonly Neighbour[])[]): number[] {
  const component = adjacency.map(() => 0);
  let count = 0;
  adjacency.forEach((_neighbours, start) => {
    if (component[start] !== 0) return;
    count += 1;
    const stack = [start];
    component[start] = count;
    while (stack.length > 0) {
      const node = stack.pop() ?? start;
      (adjacency[node] ?? []).forEach(({ to }) => {
        if (component[to] !== 0) return;
        component[to] = count;
        stack.push(to);
      });
    }
  });
  return component;
}

/** A topological order (Kahn's, nodes ready in numbering order first); undefined when the edges hold a cycle. */
export function topologicalOrder(adjacency: readonly (readonly Neighbour[])[]): number[] | undefined {
  const incoming = adjacency.map(() => 0);
  adjacency.forEach((neighbours) => neighbours.forEach(({ to }) => (incoming[to] = (incoming[to] ?? 0) + 1)));
  const ready = incoming.flatMap((count, node) => (count === 0 ? [node] : []));
  const order: number[] = [];
  // The loop also visits the nodes pushed onto `ready` while it runs.
  for (const node of ready) {
    order.push(node);
    (adjacency[node] ?? []).forEach(({ to }) => {
      incoming[to] = (incoming[to] ?? 0) - 1;
      if (incoming[to] === 0) ready.push(to);
    });
  }
  return order.length === adjacency.length ? order : undefined;
}

/** The representative of `node`'s set, halving the path on the way. */
function rootOf(parent: number[], node: number): number {
  let at = node;
  while (parent[at] !== at) {
    const up = parent[at] ?? at;
    parent[at] = parent[up] ?? up;
    at = up;
  }
  return at;
}

/** Kruskal's minimum spanning forest over undirected edges (parallel ones already collapsed): the edges kept, lightest first. */
export function spanningForest(nodeCount: number, edges: readonly Edge[]): Edge[] {
  const parent = Array.from({ length: nodeCount }, (_, node) => node);
  const byWeight = edges.map((edge, at) => ({ edge, at })).toSorted((left, right) => left.edge.weight - right.edge.weight || left.at - right.at);
  return byWeight.flatMap(({ edge }) => {
    const [fromRoot, toRoot] = [rootOf(parent, edge.from), rootOf(parent, edge.to)];
    if (fromRoot === toRoot) return [];
    parent[fromRoot] = toRoot;
    return [edge];
  });
}
