/**
 * LINKAGE: agglomerative clustering as scipy.cluster.hierarchy.linkage answers it. The closest pair of clusters
 * is merged at each step and the distances to the merged cluster follow scipy's Lance–Williams update for the
 * method; a nearest-neighbour list keeps each step's search linear. The merge table is then numbered as scipy's
 * `label` numbers it: each row the two clusters' ids (the smaller first), the distance and the size, a merged
 * cluster taking id n + its row. For the monotone methods the rows are first put in order of distance (a stable
 * sort, as scipy's); centroid and median keep the merge order, as scipy's generic algorithm does.
 */

import { VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { Matrix } from "./matrix-math";

export const LINKAGE_METHODS = ["single", "complete", "average", "weighted", "ward", "centroid", "median"] as const;
export type LinkageMethod = (typeof LINKAGE_METHODS)[number];

/** The methods scipy defines only on Euclidean distances. */
export const EUCLIDEAN_METHODS: readonly LinkageMethod[] = ["ward", "centroid", "median"];
const UNSORTED_METHODS: readonly LinkageMethod[] = ["centroid", "median"];

interface Sizes {
  x: number;
  y: number;
  other: number;
}

/** The distance from another cluster to x ∪ y, from its distances to x and y and the distance from x to y. */
type Update = (toX: number, toY: number, between: number, sizes: Sizes) => number;

const UPDATES: Record<LinkageMethod, Update> = {
  single: (toX, toY) => Math.min(toX, toY),
  complete: (toX, toY) => Math.max(toX, toY),
  average: (toX, toY, _between, { x, y }) => (x * toX + y * toY) / (x + y),
  weighted: (toX, toY) => (toX + toY) / 2,
  ward: (toX, toY, between, { x, y, other }) => Math.sqrt(((x + other) * toX * toX + (y + other) * toY * toY - other * between * between) / (x + y + other)),
  centroid: (toX, toY, between, { x, y }) =>
    Math.sqrt(Math.max(0, (x * toX * toX + y * toY * toY) / (x + y) - (x * y * between * between) / ((x + y) * (x + y)))),
  median: (toX, toY, between) => Math.sqrt(Math.max(0, (toX * toX) / 2 + (toY * toY) / 2 - (between * between) / 4)),
};

/** One merge, by a member point of each side, before the rows are numbered. */
interface Merge {
  left: number;
  right: number;
  distance: number;
}

interface Clusters {
  distances: Float64Array;
  size: number;
  sizes: number[];
  active: boolean[];
  nearest: number[];
  nearestDistance: number[];
}

const at = ({ distances, size }: Clusters, i: number, j: number): number => distances[i * size + j] ?? Number.NaN;

function setDistance(clusters: Clusters, i: number, j: number, value: number): void {
  clusters.distances[i * clusters.size + j] = value;
  clusters.distances[j * clusters.size + i] = value;
}

/** Cluster i's nearest active cluster after it (j > i), scanned afresh. */
function rescan(clusters: Clusters, i: number): void {
  const best = { index: -1, distance: Number.POSITIVE_INFINITY };
  Array.from({ length: clusters.size - i - 1 }, (_, offset) => i + 1 + offset).forEach((j) => {
    if (clusters.active[j] && at(clusters, i, j) < best.distance) Object.assign(best, { index: j, distance: at(clusters, i, j) });
  });
  clusters.nearest[i] = best.index;
  clusters.nearestDistance[i] = best.distance;
}

function initialClusters(distances: Matrix): Clusters {
  const size = distances.length;
  const flat = Float64Array.from(distances.flat());
  const clusters: Clusters = {
    distances: flat,
    size,
    sizes: Array.from({ length: size }, () => 1),
    active: Array.from({ length: size }, () => true),
    nearest: Array.from({ length: size }, () => -1),
    nearestDistance: Array.from({ length: size }, () => Number.POSITIVE_INFINITY),
  };
  clusters.nearest.forEach((_, i) => rescan(clusters, i));
  return clusters;
}

/** The active cluster whose nearest neighbour after it is closest of all, the first of those tying. */
const closestPair = (clusters: Clusters): number =>
  clusters.nearestDistance.reduce(
    (best, distance, i) => (clusters.active[i] && distance < (clusters.nearestDistance[best] ?? Number.POSITIVE_INFINITY) ? i : best),
    -1,
  );

/** Merges cluster x into y (x < y), updating the distances from every other active cluster to y. */
function mergeInto(clusters: Clusters, x: number, y: number, method: LinkageMethod): void {
  const between = at(clusters, x, y);
  const sizes = { x: clusters.sizes[x] ?? 1, y: clusters.sizes[y] ?? 1 };
  clusters.active[x] = false;
  clusters.active.forEach((alive, other) => {
    if (alive && other !== y)
      setDistance(
        clusters,
        other,
        y,
        UPDATES[method](at(clusters, other, x), at(clusters, other, y), between, { ...sizes, other: clusters.sizes[other] ?? 1 }),
      );
  });
  clusters.sizes[y] = sizes.x + sizes.y;
}

/** After merging into y, the nearest neighbours that may have changed. */
function refreshNearest(clusters: Clusters, x: number, y: number): void {
  clusters.active.forEach((alive, i) => {
    if (!alive) return;
    const stale = i === y || clusters.nearest[i] === x || clusters.nearest[i] === y;
    if (stale) rescan(clusters, i);
    else if (i < y && at(clusters, i, y) < (clusters.nearestDistance[i] ?? Number.POSITIVE_INFINITY)) {
      clusters.nearest[i] = y;
      clusters.nearestDistance[i] = at(clusters, i, y);
    }
  });
}

/** The n − 1 merges of the primitive algorithm, each by the slots merged (a slot is a member point). */
function merges(distances: Matrix, method: LinkageMethod): Merge[] {
  const clusters = initialClusters(distances);
  return Array.from({ length: Math.max(distances.length - 1, 0) }, () => {
    const x = closestPair(clusters);
    const y = clusters.nearest[x] ?? x;
    const distance = at(clusters, x, y);
    mergeInto(clusters, x, y, method);
    refreshNearest(clusters, x, y);
    return { left: x, right: y, distance };
  });
}

/** The root of a point's cluster, by union–find over the ids. */
function rootOf(parents: number[], point: number): number {
  const path: number[] = [];
  const root = { value: point };
  while ((parents[root.value] ?? root.value) !== root.value) {
    path.push(root.value);
    root.value = parents[root.value] ?? root.value;
  }
  path.forEach((node) => (parents[node] = root.value));
  return root.value;
}

/** scipy's `label`: each merge as [smaller id, larger id, distance, size], the merged cluster id n + row. */
function numbered(steps: readonly Merge[], points: number): Matrix {
  const parents = Array.from({ length: 2 * points - 1 }, (_, id) => id);
  const sizes = Array.from({ length: 2 * points - 1 }, (_, id): number => (id < points ? 1 : 0));
  return steps.map(({ left, right, distance }, row) => {
    const [a, b] = [rootOf(parents, left), rootOf(parents, right)];
    const id = points + row;
    [parents[a], parents[b], sizes[id]] = [id, id, (sizes[a] ?? 0) + (sizes[b] ?? 0)];
    return [Math.min(a, b), Math.max(a, b), distance, sizes[id] ?? 0];
  });
}

/** The merge table over a square matrix of distances between the points. */
export function linkageTable(distances: Matrix, method: LinkageMethod): Matrix | SpreadsheetError {
  if (!distances.flat().every(Number.isFinite)) return VALUE_ERROR;
  const steps = merges(distances, method);
  const ordered = UNSORTED_METHODS.includes(method) ? steps : steps.toSorted((left, right) => left.distance - right.distance);
  return numbered(ordered, distances.length);
}
