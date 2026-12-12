/**
 * DBSCAN: density-based clusters as scikit-learn's DBSCAN labels them. A row is a core row when at least
 * min_samples rows (itself included) lie within eps of it. Rows are visited in order; each unlabelled core row
 * starts a cluster, numbered from 0, that grows depth first through the neighbours of its core rows, last
 * pushed first, as scikit-learn's dbscan_inner grows it. A row no cluster reaches is noise, −1.
 */

import type { Matrix } from "./matrix-math";

export const NOISE = -1;

/** Each row's neighbours within eps, itself included, in row order. */
export const neighbourhoods = (distances: Matrix, eps: number): number[][] =>
  distances.map((row) => row.flatMap((distance, index) => (distance <= eps ? [index] : [])));

/** Grows cluster `label` from the core row `start`. */
function grow(start: number, label: number, near: readonly number[][], core: readonly boolean[], labels: number[]): void {
  const stack: number[] = [];
  const current = { row: start };
  for (;;) {
    if (labels[current.row] === NOISE) {
      labels[current.row] = label;
      if (core[current.row]) stack.push(...(near[current.row] ?? []).filter((neighbour) => labels[neighbour] === NOISE));
    }
    const next = stack.pop();
    if (next === undefined) return;
    current.row = next;
  }
}

/** Each row's cluster from 0, or −1 for noise, over a square matrix of distances. */
export function dbscanLabels(distances: Matrix, eps: number, minSamples: number): number[] {
  const near = neighbourhoods(distances, eps);
  const core = near.map((neighbours) => neighbours.length >= minSamples);
  const labels = distances.map(() => NOISE);
  const next = { label: 0 };
  labels.forEach((_, row) => {
    if (labels[row] !== NOISE || !core[row]) return;
    grow(row, next.label, near, core, labels);
    next.label += 1;
  });
  return labels;
}
