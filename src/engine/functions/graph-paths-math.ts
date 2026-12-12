/**
 * Shortest paths from one node by Dijkstra's algorithm, as networkx's: the frontier a heap ordered by
 * distance and then by push order, a node settled the first time it is popped. Weights must not be
 * negative. Pure.
 */

import { heapPop, heapPush, type HeapEntry } from "./min-heap";
import type { Neighbour } from "./edge-list";

export interface ShortestPaths {
  /** Each node's distance from the source; undefined where it cannot be reached. */
  distance: (number | undefined)[];
  /** The node before each on its shortest path; undefined for the source and nodes not reached. */
  previous: (number | undefined)[];
}

interface Search extends ShortestPaths {
  seen: (number | undefined)[];
  frontier: HeapEntry<number>[];
  pushes: number;
}

const unknownFor = (adjacency: readonly unknown[]): (number | undefined)[] => adjacency.map(() => undefined);

/** Relaxes the edges out of `node`, settled at `distance`, pushing each node it brings closer. */
function relax(neighbours: readonly Neighbour[], node: number, distance: number, search: Search): void {
  neighbours.forEach(({ to, weight }) => {
    const through = distance + weight;
    const seen = search.seen[to];
    if (search.distance[to] !== undefined || (seen !== undefined && through >= seen)) return;
    search.seen[to] = through;
    search.previous[to] = node;
    search.pushes += 1;
    heapPush(search.frontier, { key: through, order: search.pushes, value: to });
  });
}

/** The shortest distances and paths from `source` over `adjacency`. */
export function shortestPaths(adjacency: readonly (readonly Neighbour[])[], source: number): ShortestPaths {
  const frontier: HeapEntry<number>[] = [{ key: 0, order: 0, value: source }];
  const search: Search = { distance: unknownFor(adjacency), previous: unknownFor(adjacency), seen: unknownFor(adjacency), frontier, pushes: 0 };
  search.seen[source] = 0;
  let entry = heapPop(frontier);
  while (entry !== undefined) {
    if (search.distance[entry.value] === undefined) {
      search.distance[entry.value] = entry.key;
      relax(adjacency[entry.value] ?? [], entry.value, entry.key, search);
    }
    entry = heapPop(frontier);
  }
  return { distance: search.distance, previous: search.previous };
}

/** The nodes on the shortest path from the source to `target`, source first; undefined when it cannot be reached. */
export function pathTo(paths: ShortestPaths, target: number): number[] | undefined {
  if (paths.distance[target] === undefined) return undefined;
  const path: number[] = [];
  let node: number | undefined = target;
  while (node !== undefined) {
    path.push(node);
    node = paths.previous[node];
  }
  return path.toReversed();
}
