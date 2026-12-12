/**
 * CLUSTERS: a merge table cut into at most k flat clusters, as scipy's fcluster(Z, k, criterion="maxclust").
 * Each merge is given the largest distance in its subtree; the cut is the smallest of those heights that leaves
 * k clusters or fewer, every subtree at or below it one cluster. Clusters are numbered from 1 in the order
 * scipy's walk from the root finishes them.
 */

import type { Matrix } from "./matrix-math";

/** Each merge row's largest distance over its subtree. */
function subtreeHeights(table: Matrix, points: number): number[] {
  return table.reduce<number[]>((heights, [left = 0, right = 0, distance = 0]) => {
    const below = [left, right].map((id) => (id < points ? 0 : (heights[id - points] ?? 0)));
    heights.push(Math.max(distance, ...below));
    return heights;
  }, []);
}

/** How many clusters a cut at `height` leaves: one per merge above it, less than the points. */
const clustersAt = (heights: readonly number[], height: number): number => heights.length + 1 - heights.filter((value) => value <= height).length;

/** The lowest cut height leaving at most `count` clusters. */
function cutHeight(heights: readonly number[], count: number): number {
  return heights.toSorted((left, right) => left - right).find((height) => clustersAt(heights, height) <= count) ?? Number.POSITIVE_INFINITY;
}

interface Walk {
  labels: number[];
  next: number;
  /** The merge whose subtree is the cluster being labelled, or −1 above the cut. */
  leader: number;
}

/** scipy's cluster_monocrit from merge `id`: the merged children first (first, then second), then the single
 *  points (first, then second); a subtree at or below the cut is one cluster, a point above it its own. */
function walk(table: Matrix, points: number, heights: readonly number[], cut: number, id: number, state: Walk): void {
  if (state.leader === -1 && (heights[id - points] ?? 0) <= cut) {
    state.leader = id;
    state.next += 1;
  }
  const children = (table[id - points] ?? []).slice(0, 2);
  children.filter((child) => child >= points).forEach((child) => walk(table, points, heights, cut, child, state));
  children
    .filter((child) => child < points)
    .forEach((child) => {
      if (state.leader === -1) state.next += 1;
      state.labels[child] = state.next;
    });
  if (state.leader === id) state.leader = -1;
}

/** Each point's flat cluster, from 1, cutting the merge table of `points` points into at most `count` clusters. */
export function flatClusters(table: Matrix, points: number, count: number): number[] {
  if (count >= points) return Array.from({ length: points }, (_, point) => point + 1);
  const heights = subtreeHeights(table, points);
  const state: Walk = { labels: Array.from({ length: points }, () => 0), next: 0, leader: -1 };
  walk(table, points, heights, cutHeight(heights, count), 2 * points - 2, state);
  return state.labels;
}
