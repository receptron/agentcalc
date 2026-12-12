/**
 * The internal clustering scores as scikit-learn's sklearn.metrics computes them from the data and one
 * labelling: silhouette_samples (and silhouette_score, their mean), calinski_harabasz_score and
 * davies_bouldin_score. Pure.
 */

import { DIV_ZERO_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { Distance } from "./distance-metrics-math";
import type { LabelClasses } from "./label-classes-math";
import type { Matrix } from "./matrix-math";

export interface LabelledRows {
  rows: Matrix;
  labels: LabelClasses;
}

const MIN_CLUSTERS = 2;

/** #DIV/0! unless there are at least two clusters and fewer clusters than rows, as scikit-learn requires. */
export const clusterCountFailure = ({ rows, labels }: LabelledRows): SpreadsheetError | undefined =>
  labels.sizes.length >= MIN_CLUSTERS && labels.sizes.length < rows.length ? undefined : DIV_ZERO_ERROR;

/** The summed distance from row `at` to the rows of each class, itself left out. */
function distanceSums({ rows, labels }: LabelledRows, at: number, distance: Distance): number[] {
  const sums = labels.sizes.map(() => 0);
  const row = rows[at] ?? [];
  rows.forEach((other, index) => {
    const cluster = labels.classes[index] ?? 0;
    if (index !== at) sums[cluster] = (sums[cluster] ?? 0) + distance(row, other);
  });
  return sums;
}

/** (b − a) / max(a, b) from one row's sums: 0 where that is not a number (a cluster of one, or a = b = 0). */
function silhouetteOf(sums: readonly number[], own: number, sizes: readonly number[]): number {
  const within = (sums[own] ?? 0) / ((sizes[own] ?? 0) - 1);
  const nearest = sums.reduce((least, sum, cluster) => (cluster === own ? least : Math.min(least, sum / (sizes[cluster] ?? 1))), Number.POSITIVE_INFINITY);
  const value = (nearest - within) / Math.max(within, nearest);
  return Number.isNaN(value) ? 0 : value;
}

/** silhouette_samples: each row's silhouette; #DIV/0! when a distance is not a number. */
export function silhouetteSamples(labelled: LabelledRows, distance: Distance): number[] | SpreadsheetError {
  const all = labelled.rows.map((_, at) => distanceSums(labelled, at, distance));
  if (all.flat().some(Number.isNaN)) return DIV_ZERO_ERROR;
  return all.map((sums, at) => silhouetteOf(sums, labelled.labels.classes[at] ?? 0, labelled.labels.sizes));
}

const squaredDistance = (u: readonly number[], v: readonly number[]): number => u.reduce((sum, value, index) => sum + (value - (v[index] ?? 0)) ** 2, 0);

const meanOf = (rows: Matrix): number[] =>
  Array.from({ length: rows[0]?.length ?? 0 }, (_, column) => rows.reduce((sum, row) => sum + (row[column] ?? 0), 0) / rows.length);

/** Each class's rows. */
const membersOf = ({ rows, labels }: LabelledRows): Matrix[] =>
  labels.sizes.map((_, cluster) => rows.filter((_row, index) => labels.classes[index] === cluster));

/** calinski_harabasz_score: between- over within-cluster dispersion, scaled by (n − k) / (k − 1); 1 when every cluster's spread is 0. */
export function calinskiHarabasz(labelled: LabelledRows): number {
  const centre = meanOf(labelled.rows);
  const clusters = membersOf(labelled);
  const centroids = clusters.map(meanOf);
  const between = clusters.reduce((sum, members, cluster) => sum + members.length * squaredDistance(centroids[cluster] ?? [], centre), 0);
  const within = clusters.reduce((sum, members, cluster) => sum + members.reduce((inner, row) => inner + squaredDistance(row, centroids[cluster] ?? []), 0), 0);
  const [n, k] = [labelled.rows.length, clusters.length];
  return within === 0 ? 1 : (between * (n - k)) / (within * (k - 1));
}

const euclidean = (u: readonly number[], v: readonly number[]): number => Math.sqrt(squaredDistance(u, v));

/** The worst similarity of cluster `at` to another: (sᵢ + sⱼ) / dᵢⱼ, a pair whose centroids coincide left out. */
function worstSimilarity(at: number, spreads: readonly number[], centroids: Matrix): number {
  const own = centroids[at] ?? [];
  return centroids.reduce((worst, other, cluster) => {
    const apart = euclidean(own, other);
    return apart === 0 ? worst : Math.max(worst, ((spreads[at] ?? 0) + (spreads[cluster] ?? 0)) / apart);
  }, 0);
}

/** davies_bouldin_score: the mean over clusters of the worst similarity; 0 when every spread or every centroid distance is 0. */
export function daviesBouldin(labelled: LabelledRows): number {
  const clusters = membersOf(labelled);
  const centroids = clusters.map(meanOf);
  const spreads = clusters.map((members, cluster) => members.reduce((sum, row) => sum + euclidean(row, centroids[cluster] ?? []), 0) / members.length);
  const apart = centroids.some((centroid) => centroids.some((other) => euclidean(centroid, other) !== 0));
  if (spreads.every((spread) => spread === 0) || !apart) return 0;
  return centroids.reduce((sum, _centroid, at) => sum + worstSimilarity(at, spreads, centroids), 0) / centroids.length;
}
