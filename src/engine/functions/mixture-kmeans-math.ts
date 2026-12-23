/**
 * GAUSSIAN.MIXTURE's start: scikit-learn 1.10.0's KMeans(k, n_init=1) labels with its own arithmetic. KMEANS keeps its
 * own reading; here the distances are ‖x‖² + ‖c‖² − 2x·c, k-means++ sums its potentials in chunks and draws candidates
 * in two stages, and Lloyd stops on the centres' shift within tol, because near ties in those sums pick the local
 * optimum EM starts from.
 */

import { MAX_ITERATIONS, runningTotals, searchRunning, uniformDraw } from "./kmeans-math";
import { dot } from "./linear-algebra-math";
import type { Matrix } from "./matrix-math";
import { numpyMean, numpySum } from "./numpy-sum";

// KMeans's default tol, scaled by the rows' mean squared norm over the width.
const KMEANS_TOLERANCE = 1e-4;
// The samples k-means++ sums one potential over before the chunks are added together.
const CHUNK_SIZE = 256;
// _recompute_threshold for doubles: a norm-form distance below this share of the two norms is computed directly.
const RECOMPUTE_SHARE = 1e-8;
// _euclidean_dense_dense adds the squared differences four at a time.
const UNROLL = 4;

/** The rows with their squared norms. */
export interface Rows {
  x: Matrix;
  norms: number[];
}

/** _euclidean_dense_dense: the squared differences summed four at a time, then the rest one by one. */
export function directDistance(a: readonly number[], b: readonly number[]): number {
  const whole = a.length - (a.length % UNROLL);
  const square = (index: number): number => ((a[index] ?? 0) - (b[index] ?? 0)) ** 2;
  const blocks = Array.from({ length: whole / UNROLL }, (_, block) => block * UNROLL);
  const head = blocks.reduce((sum, i) => sum + (square(i) + square(i + 1) + square(i + 2) + square(i + 3)), 0);
  return a.slice(whole).reduce((sum, _, k) => sum + square(whole + k), head);
}

/** One sample's squared distance to a candidate as _kmeans_plusplus_trials_dense forms it. */
function trialDistance(rows: Rows, candidate: number, sample: number): number {
  const norms = (rows.norms[sample] ?? 0) + (rows.norms[candidate] ?? 0);
  const distance = -2 * dot(rows.x[candidate] ?? [], rows.x[sample] ?? []) + norms;
  return distance < RECOMPUTE_SHARE * norms ? directDistance(rows.x[sample] ?? [], rows.x[candidate] ?? []) : distance;
}

export interface Trial {
  distances: number[];
  chunks: number[];
}

/** Each sample's distance to its nearest centre once `candidate` joins, and their sums chunk by chunk. */
export function trial(rows: Rows, candidate: number, closest: readonly number[]): Trial {
  const distances = rows.x.map((_, sample) => {
    const distance = trialDistance(rows, candidate, sample);
    const held = closest[sample] ?? Number.POSITIVE_INFINITY;
    return held < distance ? held : distance;
  });
  const chunks = Array.from({ length: Math.ceil(distances.length / CHUNK_SIZE) }, (_, chunk) =>
    distances.slice(chunk * CHUNK_SIZE, (chunk + 1) * CHUNK_SIZE).reduce((sum, value) => sum + value, 0),
  );
  return { distances, chunks };
}

/** _kmeans_plusplus_sample_candidates: the chunk reaching `target`, then its sample reaching the remainder, a sample
 *  with no potential never chosen. */
function sampledCandidate(totals: readonly number[], current: Trial, target: number): number {
  const chunk = searchRunning(totals, target);
  const start = chunk * CHUNK_SIZE;
  const state = { candidate: start, reached: 0, rest: chunk > 0 ? target - (totals[chunk - 1] ?? 0) : target };
  current.distances.slice(start, start + CHUNK_SIZE).some((potential, k) => {
    if (!(potential > 0)) return false;
    state.candidate = start + k;
    state.reached += potential;
    return state.reached >= state.rest;
  });
  return state.candidate;
}

/** One greedy step: candidates drawn in proportion to the potentials, the one whose chunk sums total least kept. */
function nextTrial(rows: Rows, current: Trial, trials: number, nextWord: () => number): { index: number; trial: Trial } {
  const totals = runningTotals(current.chunks);
  const targets = Array.from({ length: trials }, () => uniformDraw(nextWord) * (totals.at(-1) ?? 0));
  const candidates = targets.map((target) => sampledCandidate(totals, current, target));
  const options = candidates.map((candidate) => trial(rows, candidate, current.distances));
  const potentials = options.map((option) => numpySum(option.chunks));
  const best = potentials.reduce((chosen, total, index) => (total < (potentials[chosen] ?? Number.POSITIVE_INFINITY) ? index : chosen), 0);
  return { index: candidates[best] ?? 0, trial: options[best] ?? current };
}

/** _kmeans_plusplus: the first centre by numpy's choice over equal weights, each next by nextTrial. */
function plusPlus(rows: Rows, count: number, nextWord: () => number): Matrix {
  const shares = runningTotals(rows.x.map(() => 1 / rows.x.length));
  const last = shares.at(-1) ?? 1;
  const first = searchRunning(
    shares.map((share) => share / last),
    uniformDraw(nextWord),
    true,
  );
  const state = { trial: trial(rows, first, []), indices: [first] };
  const trials = 2 + Math.floor(Math.log(count));
  Array.from({ length: count - 1 }).forEach(() => {
    const next = nextTrial(rows, state.trial, trials, nextWord);
    Object.assign(state, { trial: next.trial, indices: [...state.indices, next.index] });
  });
  return state.indices.map((index) => [...(rows.x[index] ?? [])]);
}

/** Each row's label: the first centre with the least ‖c‖² − 2x·c. */
function nearestLabels(x: Matrix, centers: Matrix): number[] {
  const norms = centers.map((center) => dot(center, center));
  return x.map((row) => {
    const scores = centers.map((center, j) => (norms[j] ?? 0) + -2 * dot(row, center));
    return scores.reduce((best, score, j) => (score < (scores[best] ?? Number.POSITIVE_INFINITY) ? j : best), 0);
  });
}

interface Sums {
  sums: Matrix;
  weights: number[];
}

/** Each cluster's running sum and size, in row order. */
function clusterSums(x: Matrix, labels: readonly number[], count: number): Sums {
  const width = x[0]?.length ?? 0;
  const sums = Array.from({ length: count }, () => Array.from({ length: width }, () => 0));
  const weights = Array.from({ length: count }, () => 0);
  x.forEach((row, i) => {
    const cluster = labels[i] ?? 0;
    weights[cluster] = (weights[cluster] ?? 0) + 1;
    row.forEach((value, c) => ((sums[cluster] ?? [])[c] = ((sums[cluster] ?? [])[c] ?? 0) + value));
  });
  return { sums, weights };
}

/** _relocate_empty_clusters_dense: each empty cluster takes, in turn, a row farthest from its old centre, unless every
 *  row sits on it. numpy's argpartition hands several empty clusters their rows in no set order; here the farthest
 *  goes first, the earlier of tied rows. */
function relocate(x: Matrix, old: Matrix, labels: readonly number[], state: Sums): void {
  const empty = state.weights.flatMap((weight, cluster) => (weight === 0 ? [cluster] : []));
  if (empty.length === 0) return;
  const distances = x.map((row, i) => numpySum(row.map((value, c) => (value - (old[labels[i] ?? 0]?.[c] ?? 0)) ** 2)));
  if (distances.every((distance) => distance === 0)) return;
  const farthest = distances.map((distance, row) => ({ distance, row })).toSorted((left, right) => right.distance - left.distance);
  empty.forEach((cluster, index) => {
    const row = farthest[index]?.row ?? 0;
    const from = labels[row] ?? 0;
    state.sums[from] = (state.sums[from] ?? []).map((value, c) => value - (x[row]?.[c] ?? 0));
    state.sums[cluster] = [...(x[row] ?? [])];
    state.weights[cluster] = 1;
    state.weights[from] = (state.weights[from] ?? 0) - 1;
  });
}

/** _average_centers: each sum times its size's reciprocal; an empty cluster copies the largest cluster's row as the
 *  loop has left it, its mean when it came earlier and its sum when later. */
function averaged({ sums, weights }: Sums): Matrix {
  const largest = weights.reduce((best, weight, j) => (weight > (weights[best] ?? 0) ? j : best), 0);
  const centers = sums.map((sum) => [...sum]);
  centers.forEach((center, j) => {
    const weight = weights[j] ?? 0;
    centers[j] = weight > 0 ? center.map((value) => value * (1 / weight)) : [...(centers[largest] ?? center)];
  });
  return centers;
}

/** One Lloyd step: the labels the centres give, the centres they move to and the summed squared shift. */
function lloydStep(x: Matrix, centers: Matrix): { labels: number[]; centers: Matrix; shift: number } {
  const labels = nearestLabels(x, centers);
  const state = clusterSums(x, labels, centers.length);
  relocate(x, centers, labels, state);
  const moved = averaged(state);
  const shift = numpySum(moved.map((center, j) => Math.sqrt(directDistance(center, centers[j] ?? [])) ** 2));
  return { labels, centers: moved, shift };
}

/** _kmeans_single_lloyd: steps until the labels repeat or the centres' shift is within `tolerance`, the rows then
 *  relabelled by the last centres unless the labels repeated. */
export function mixtureLloyd(x: Matrix, start: Matrix, tolerance: number): { labels: number[]; centers: Matrix } {
  const state = { centers: start, labels: x.map(() => -1), strict: false };
  Array.from({ length: MAX_ITERATIONS }).some(() => {
    const step = lloydStep(x, state.centers);
    state.strict = step.labels.every((label, i) => label === state.labels[i]);
    Object.assign(state, { centers: step.centers, labels: step.labels });
    return state.strict || step.shift <= tolerance;
  });
  return { labels: state.strict ? state.labels : nearestLabels(x, state.centers), centers: state.centers };
}

/** The rows less their column means (numpy's mean down each column), and KMeans's tolerance from them. */
export function centred(rows: Matrix): { x: Matrix; tolerance: number } {
  const width = rows[0]?.length ?? 0;
  const columnSum = (c: number): number => (width === 1 ? numpySum(rows.map((row) => row[0] ?? 0)) : rows.reduce((sum, row) => sum + (row[c] ?? 0), 0));
  const mean = Array.from({ length: width }, (_, c) => columnSum(c) / rows.length);
  const x = rows.map((row) => row.map((value, c) => value - (mean[c] ?? 0)));
  return { x, tolerance: (KMEANS_TOLERANCE * numpyMean(x.map((row) => dot(row, row)))) / width };
}

/** KMeans's labels for the rows: k-means++ then Lloyd, both on the centred rows. */
export function mixtureKMeans(rows: Matrix, count: number, nextWord: () => number): number[] {
  const { x, tolerance } = centred(rows);
  const start = plusPlus({ x, norms: x.map((row) => dot(row, row)) }, count, nextWord);
  return mixtureLloyd(x, start, tolerance).labels;
}
