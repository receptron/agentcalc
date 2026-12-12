/**
 * Node centralities as networkx 3.7 computes them: degree, betweenness (Brandes's accumulation over
 * networkx's Dijkstra, normalised), closeness (Wasserman–Faust's improvement, distances towards the node)
 * and PageRank (networkx's power iteration, tolerance and iteration cap). Pure.
 */

import { NUM_ERROR } from "../spreadsheet-errors";
import { heapPop, heapPush, type HeapEntry } from "./min-heap";
import type { Neighbour } from "./edge-list";
import type { Read } from "./table-args";

type Adjacency = readonly (readonly Neighbour[])[];

/** Each node's degree: undirected, its edges with a self-loop counted twice; directed, out plus in. */
function degreesOf(adjacency: Adjacency, directed: boolean): number[] {
  if (!directed) return adjacency.map((neighbours, node) => neighbours.length + neighbours.filter(({ to }) => to === node).length);
  const degrees = adjacency.map((neighbours) => neighbours.length);
  adjacency.forEach((neighbours) => neighbours.forEach(({ to }) => (degrees[to] = (degrees[to] ?? 0) + 1)));
  return degrees;
}

/** Each node's degree over n − 1; 1 each when there is one node. */
export function degreeCentrality(adjacency: Adjacency, directed: boolean): number[] {
  const n = adjacency.length;
  const degrees = degreesOf(adjacency, directed);
  return n <= 1 ? degrees.map(() => 1) : degrees.map((degree) => degree / (n - 1));
}

interface Accumulation {
  /** The nodes in the order they were settled. */
  order: number[];
  /** Each node's predecessors on shortest paths. */
  predecessors: number[][];
  /** Each node's number of shortest paths from the source. */
  paths: number[];
}

/** networkx's _single_source_dijkstra_path_basic: settle order, predecessors and path counts from `source`. */
function shortestPathCounts(adjacency: Adjacency, source: number): Accumulation {
  const result: Accumulation = { order: [], predecessors: adjacency.map(() => []), paths: adjacency.map(() => 0) };
  const settled = new Map<number, number>();
  const seen = new Map<number, number>([[source, 0]]);
  const frontier: HeapEntry<[number, number]>[] = [];
  let pushes = 0;
  result.paths[source] = 1;
  heapPush(frontier, { key: 0, order: pushes, value: [source, source] });
  let entry = heapPop(frontier);
  while (entry !== undefined) {
    const [from, node] = entry.value;
    if (!settled.has(node)) {
      result.paths[node] = (result.paths[node] ?? 0) + (node === source ? 0 : (result.paths[from] ?? 0));
      result.order.push(node);
      settled.set(node, entry.key);
      pushes = relaxCounting(adjacency[node] ?? [], node, entry.key, { settled, seen, frontier, pushes, result });
    }
    entry = heapPop(frontier);
  }
  return result;
}

interface CountingSearch {
  settled: Map<number, number>;
  seen: Map<number, number>;
  frontier: HeapEntry<[number, number]>[];
  pushes: number;
  result: Accumulation;
}

/** One node's relaxation in the counting search; answers the push count. */
function relaxCounting(neighbours: readonly Neighbour[], node: number, distance: number, search: CountingSearch): number {
  const { settled, seen, frontier, result } = search;
  return neighbours.reduce((pushes, { to, weight }) => {
    const through = distance + weight;
    const held = seen.get(to);
    if (!settled.has(to) && (held === undefined || through < held)) {
      seen.set(to, through);
      heapPush(frontier, { key: through, order: pushes + 1, value: [node, to] });
      result.paths[to] = 0;
      result.predecessors[to] = [node];
      return pushes + 1;
    }
    // Settled or not, as networkx does: a zero-weight edge into a settled node still adds a shortest path.
    if (through === held) {
      result.paths[to] = (result.paths[to] ?? 0) + (result.paths[node] ?? 0);
      result.predecessors[to]?.push(node);
    }
    return pushes;
  }, search.pushes);
}

/** Adds the source's dependencies to `betweenness` (Brandes's back-propagation, as networkx's _accumulate_basic). */
function accumulate(betweenness: number[], { order, predecessors, paths }: Accumulation, source: number): void {
  const dependency = betweenness.map(() => 0);
  order.toReversed().forEach((node) => {
    const share = (1 + (dependency[node] ?? 0)) / (paths[node] ?? 1);
    (predecessors[node] ?? []).forEach((before) => {
      dependency[before] = (dependency[before] ?? 0) + (paths[before] ?? 0) * share;
    });
    if (node !== source) betweenness[node] = (betweenness[node] ?? 0) + (dependency[node] ?? 0);
  });
}

/** Normalised betweenness: each node's share of the shortest paths between other pairs, over (n − 1)(n − 2). */
export function betweennessCentrality(adjacency: Adjacency): number[] {
  const betweenness = adjacency.map(() => 0);
  adjacency.forEach((_neighbours, source) => accumulate(betweenness, shortestPathCounts(adjacency, source), source));
  const n = adjacency.length;
  return n <= 2 ? betweenness : betweenness.map((value) => value / ((n - 1) * (n - 2)));
}

/** Closeness over distances towards each node (`towards[n]` the distances from n in the reversed graph). */
export function closenessCentrality(towards: readonly (readonly (number | undefined)[])[]): number[] {
  const n = towards.length;
  return towards.map((distances) => {
    const reached = distances.filter((distance): distance is number => distance !== undefined);
    const total = reached.reduce((sum, distance) => sum + distance, 0);
    if (!(total > 0) || n <= 1) return 0;
    return ((reached.length - 1) / total) * ((reached.length - 1) / (n - 1));
  });
}

const DAMPING = 0.85;
const MAX_ITERATIONS = 100;
const TOLERANCE = 1e-6;

/** One power-iteration step: x·A (rows normalised) plus the dangling mass, damped toward the uniform vector. */
function pagerankStep(adjacency: Adjacency, outWeight: readonly number[], rank: readonly number[]): number[] {
  const n = adjacency.length;
  const next = rank.map(() => 0);
  adjacency.forEach((neighbours, node) => {
    const total = outWeight[node] ?? 0;
    if (total === 0) return;
    neighbours.forEach(({ to, weight }) => {
      next[to] = (next[to] ?? 0) + ((rank[node] ?? 0) * weight) / total;
    });
  });
  const dangling = rank.reduce((sum, value, node) => (outWeight[node] === 0 ? sum + value : sum), 0);
  return next.map((value) => DAMPING * (value + dangling / n) + (1 - DAMPING) / n);
}

/** PageRank by networkx's power iteration; #NUM! when it does not converge within its iteration cap. */
export function pagerank(adjacency: Adjacency): Read<number[]> {
  const n = adjacency.length;
  const outWeight = adjacency.map((neighbours) => neighbours.reduce((sum, { weight }) => sum + weight, 0));
  let rank = adjacency.map(() => 1 / n);
  const converged = Array.from({ length: MAX_ITERATIONS }).some(() => {
    const next = pagerankStep(adjacency, outWeight, rank);
    const change = next.reduce((sum, value, node) => sum + Math.abs(value - (rank[node] ?? 0)), 0);
    rank = next;
    return change < n * TOLERANCE;
  });
  return converged ? rank : NUM_ERROR;
}
