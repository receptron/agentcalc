/**
 * KMEANS: Lloyd's iterations as scikit-learn's KMeans(n_init=1, tol=0) runs them. Each step labels every row by
 * its nearest centre (the first of those tying) and moves each centre to its rows' mean; a cluster left empty
 * takes the row farthest from its own centre, as scikit-learn relocates it. It stops when no label changes or
 * no centre moves, or after scikit-learn's iteration bound, the rows then labelled by the last centres.
 * Without starting centres, scikit-learn's greedy k-means++ chooses them from a Mersenne Twister stream.
 */

import type { Matrix } from "./matrix-math";

// scikit-learn's default max_iter.
const MAX_ITERATIONS = 300;
// numpy's random_sample: 27 high bits of one word and 26 of the next make a double in [0, 1).
const [HIGH_SHIFT, LOW_SHIFT, HIGH_SCALE, DOUBLE_SCALE] = [5, 6, 67_108_864, 9_007_199_254_740_992];

export interface KMeansFit {
  labels: number[];
  centers: Matrix;
  inertia: number;
}

const squaredDistance = (u: readonly number[], v: readonly number[]): number => u.reduce((sum, value, index) => sum + (value - (v[index] ?? 0)) ** 2, 0);

interface Nearest {
  index: number;
  distance: number;
}

/** The nearest centre to a row, the first of those tying, and the squared distance to it. */
const nearestCenter = (row: readonly number[], centers: Matrix): Nearest =>
  centers.reduce<Nearest>(
    (best, center, index) => {
      const distance = squaredDistance(row, center);
      return distance < best.distance ? { index, distance } : best;
    },
    { index: 0, distance: Number.POSITIVE_INFINITY },
  );

/** Each row's nearest centre. */
export const assignments = (rows: Matrix, centers: Matrix): Nearest[] => rows.map((row) => nearestCenter(row, centers));

/** The clusters left empty take, in turn, the rows farthest from their centres (scikit-learn's relocation). */
function relocated(labels: number[], nearest: readonly Nearest[], count: number): number[] {
  const used = new Set(labels);
  const empty = Array.from({ length: count }, (_, cluster) => cluster).filter((cluster) => !used.has(cluster));
  const farthest = nearest
    .map(({ distance }, row) => ({ distance, row }))
    .toSorted((left, right) => right.distance - left.distance)
    .slice(0, empty.length);
  const moved = [...labels];
  empty.forEach((cluster, index) => {
    const row = farthest[index]?.row;
    if (row !== undefined) moved[row] = cluster;
  });
  return moved;
}

/** Each cluster's mean over the rows labelled with it. */
function means(rows: Matrix, labels: readonly number[], count: number, width: number): Matrix {
  const sums = Array.from({ length: count }, () => Array.from({ length: width }, () => 0));
  const counts = Array.from({ length: count }, () => 0);
  rows.forEach((row, index) => {
    const cluster = labels[index] ?? 0;
    counts[cluster] = (counts[cluster] ?? 0) + 1;
    row.forEach((value, col) => ((sums[cluster] ?? [])[col] = ((sums[cluster] ?? [])[col] ?? 0) + value));
  });
  return sums.map((sum, cluster) => sum.map((value) => value / (counts[cluster] ?? 1)));
}

interface Step {
  labels: number[];
  centers: Matrix;
}

/** One Lloyd step from `centers`: the labels they give and the centres those labels move to. */
function lloydStep(rows: Matrix, centers: Matrix): Step {
  const nearest = assignments(rows, centers);
  const labels = nearest.map(({ index }) => index);
  const width = rows[0]?.length ?? 0;
  return { labels, centers: means(rows, relocated(labels, nearest, centers.length), centers.length, width) };
}

const sameLabels = (left: readonly number[], right: readonly number[]): boolean => left.every((label, index) => label === right[index]);
const sameCenters = (left: Matrix, right: Matrix): boolean => left.every((row, r) => row.every((value, c) => value === right[r]?.[c]));

/** Lloyd's iterations from `start` until the labels hold or the centres stop, then the final labels and inertia. */
export function lloyd(rows: Matrix, start: Matrix): KMeansFit {
  const state = { centers: start, labels: rows.map(() => -1), settled: false };
  Array.from({ length: MAX_ITERATIONS }).some(() => {
    const step = lloydStep(rows, state.centers);
    state.settled = sameLabels(step.labels, state.labels);
    const stopped = state.settled || sameCenters(step.centers, state.centers);
    Object.assign(state, { centers: step.centers, labels: step.labels });
    return stopped;
  });
  const nearest = assignments(rows, state.centers);
  const labels = state.settled ? state.labels : nearest.map(({ index }) => index);
  const inertia = rows.reduce((sum, row, index) => sum + squaredDistance(row, state.centers[labels[index] ?? 0] ?? []), 0);
  return { labels, centers: state.centers, inertia };
}

/** numpy's legacy random_sample over a stream of 32-bit words. */
const uniformDraw = (nextWord: () => number): number => ((nextWord() >>> HIGH_SHIFT) * HIGH_SCALE + (nextWord() >>> LOW_SHIFT)) / DOUBLE_SCALE;

/** The first index whose running total reaches `target` (numpy's searchsorted, side "left"), or passes it
 *  (side "right"), clipped to the last. */
function searchRunning(totals: readonly number[], target: number, passing = false): number {
  const found = totals.findIndex((total) => (passing ? total > target : total >= target));
  return found === -1 ? totals.length - 1 : found;
}

const runningTotals = (values: readonly number[]): number[] => {
  const sum = { value: 0 };
  return values.map((value) => (sum.value += value));
};

/** One greedy k-means++ choice: of several candidates drawn in proportion to the squared distances, the one
 *  that lowers the total most. */
function nextCenter(rows: Matrix, closest: number[], trials: number, nextWord: () => number): number[] {
  const totals = runningTotals(closest);
  const potential = closest.reduce((sum, value) => sum + value, 0);
  const candidates = Array.from({ length: trials }, () => searchRunning(totals, uniformDraw(nextWord) * potential));
  const options = candidates.map((candidate) => rows.map((row, index) => Math.min(closest[index] ?? 0, squaredDistance(rows[candidate] ?? [], row))));
  const totalsOf = options.map((option) => option.reduce((sum, value) => sum + value, 0));
  const best = totalsOf.reduce((chosen, total, index) => (total < (totalsOf[chosen] ?? Number.POSITIVE_INFINITY) ? index : chosen), 0);
  closest.splice(0, closest.length, ...(options[best] ?? closest));
  return rows[candidates[best] ?? 0] ?? [];
}

/** scikit-learn's greedy k-means++: the first centre drawn uniformly as numpy's choice draws it (its running
 *  shares scaled to end at 1), each next one by nextCenter. */
export function kMeansPlusPlus(rows: Matrix, count: number, nextWord: () => number): Matrix {
  const shares = runningTotals(rows.map(() => 1 / rows.length));
  const last = shares.at(-1) ?? 1;
  const first =
    rows[
      searchRunning(
        shares.map((share) => share / last),
        uniformDraw(nextWord),
        true,
      )
    ] ?? [];
  const closest = rows.map((row) => squaredDistance(first, row));
  const trials = 2 + Math.floor(Math.log(count));
  return [first, ...Array.from({ length: count - 1 }, () => nextCenter(rows, closest, trials, nextWord))];
}

/** How many distinct rows there are. */
export const distinctRows = (rows: Matrix): number => new Set(rows.map((row) => row.join(","))).size;
