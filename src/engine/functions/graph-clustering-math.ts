/**
 * Triangles and clustering on an undirected graph, weights ignored and self-loops left out, as networkx
 * 3.7's triangles, clustering, average_clustering and transitivity. Pure.
 */

import type { Neighbour } from "./edge-list";
import { pythonSum } from "./python-sum-math";

/** Each node's neighbours other than itself. */
const neighbourSets = (adjacency: readonly (readonly Neighbour[])[]): Set<number>[] =>
  adjacency.map((neighbours, node) => new Set(neighbours.map(({ to }) => to).filter((to) => to !== node)));

/** How many members two sets share, walking the smaller so a hub with many leaves stays linear. */
function sharedCount(left: ReadonlySet<number>, right: ReadonlySet<number>): number {
  const [small, large] = left.size <= right.size ? [left, right] : [right, left];
  return [...small].filter((member) => large.has(member)).length;
}

/** The triangles through each node: the edges among its neighbours. */
export function triangles(adjacency: readonly (readonly Neighbour[])[]): number[] {
  const sets = neighbourSets(adjacency);
  return sets.map((own) => {
    const links = [...own].reduce((count, w) => count + sharedCount(own, sets[w] ?? new Set()), 0);
    return links / 2;
  });
}

/** Each node's clustering coefficient 2T/(d(d − 1)); 0 below two neighbours. */
export function clustering(adjacency: readonly (readonly Neighbour[])[]): number[] {
  const sets = neighbourSets(adjacency);
  return triangles(adjacency).map((count, node) => {
    const degree = sets[node]?.size ?? 0;
    return degree < 2 ? 0 : (2 * count) / (degree * (degree - 1));
  });
}

/** The mean of the clustering coefficients over every node. */
export const averageClustering = (adjacency: readonly (readonly Neighbour[])[]): number => {
  const coefficients = clustering(adjacency);
  return pythonSum(coefficients) / coefficients.length;
};

/** Three times the triangles over the connected triples, ΣT / Σ d(d − 1)/2; 0 with no triangle. */
export function transitivity(adjacency: readonly (readonly Neighbour[])[]): number {
  const sets = neighbourSets(adjacency);
  const closed = triangles(adjacency).reduce((sum, value) => sum + value, 0);
  const triples = sets.reduce((sum, own) => sum + (own.size * (own.size - 1)) / 2, 0);
  return closed === 0 ? 0 : closed / triples;
}
