/**
 * Bridges and articulation points of an undirected graph, as networkx 3.7's bridges and
 * articulation_points: an edge whose removal disconnects its ends, and a node whose removal leaves more
 * components. Self-loops and parallel edges change neither. Found by Tarjan's low-link depth-first search,
 * kept on an explicit stack so a long chain does not overflow the call stack. Pure.
 */

import type { Neighbour } from "./edge-list";

/** The bridges as [earlier, later] node pairs, and the articulation points, both in node order. */
export interface Cuts {
  bridges: [number, number][];
  articulation: number[];
}

interface Frame {
  node: number;
  parent: number;
  next: number;
}

interface Walk {
  order: number[];
  low: number[];
  counter: number;
  cuts: Cuts;
  cutNodes: Set<number>;
}

/** Visits `node` for the first time. */
function enter(walk: Walk, stack: Frame[], node: number, parent: number): void {
  walk.order[node] = walk.counter;
  walk.low[node] = walk.counter;
  walk.counter += 1;
  stack.push({ node, parent, next: 0 });
}

/** Finishes `frame`: passes its low link up and records a bridge or a cut node above it. */
function leave(walk: Walk, frame: Frame, rootChildren: number[]): void {
  const { node, parent } = frame;
  if (parent < 0) return;
  walk.low[parent] = Math.min(walk.low[parent] ?? 0, walk.low[node] ?? 0);
  if ((walk.low[node] ?? 0) > (walk.order[parent] ?? 0)) walk.cuts.bridges.push([Math.min(parent, node), Math.max(parent, node)]);
  if ((walk.low[node] ?? 0) >= (walk.order[parent] ?? 0)) walk.cutNodes.add(parent);
  rootChildren[parent] = (rootChildren[parent] ?? 0) + 1;
}

/** One step of the search: the next neighbour of the frame on top, or leaving it. */
function step(walk: Walk, stack: Frame[], adjacency: readonly (readonly Neighbour[])[], rootChildren: number[]): void {
  const frame = stack.at(-1);
  if (!frame) return;
  const neighbour = adjacency[frame.node]?.[frame.next];
  frame.next += 1;
  if (!neighbour) {
    stack.pop();
    leave(walk, frame, rootChildren);
    return;
  }
  const { to } = neighbour;
  if (to === frame.node || to === frame.parent) return;
  if (walk.order[to] === undefined) enter(walk, stack, to, frame.node);
  else walk.low[frame.node] = Math.min(walk.low[frame.node] ?? 0, walk.order[to] ?? 0);
}

/** The graph's bridges and articulation points. `adjacency` is undirected with parallel edges collapsed. */
export function cutsOf(adjacency: readonly (readonly Neighbour[])[]): Cuts {
  const walk: Walk = { order: [], low: [], counter: 0, cuts: { bridges: [], articulation: [] }, cutNodes: new Set() };
  const roots: number[] = [];
  const rootChildren: number[] = [];
  adjacency.forEach((_neighbours, root) => {
    if (walk.order[root] !== undefined) return;
    roots.push(root);
    const stack: Frame[] = [];
    enter(walk, stack, root, -1);
    while (stack.length > 0) step(walk, stack, adjacency, rootChildren);
  });
  roots.forEach((root) => {
    if ((rootChildren[root] ?? 0) < 2) walk.cutNodes.delete(root);
  });
  const bridges = walk.cuts.bridges.toSorted(([a, b], [c, d]) => a - c || b - d);
  return { bridges, articulation: [...walk.cutNodes].toSorted((a, b) => a - b) };
}
