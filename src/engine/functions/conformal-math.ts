/**
 * The rules of CONFORMAL.INTERVAL and CONFORMAL.SET, split conformal prediction as MAPIE 1.6 computes it: the
 * calibration scores' ⌈(1 − α)(n + 1)⌉-th smallest is the threshold, which covers a new point with probability at
 * least 1 − α, in exact arithmetic, when the points are exchangeable. Scores are |y − ŷ| (SplitConformalRegressor); for conformalized
 * quantile regression (ConformalizedQuantileRegressor) lo − y and y − hi, each side at α/2, or with the symmetric
 * correction their max at α; and 1 − p of the true class for sets (SplitConformalClassifier's "lac").
 */

import { numpySum } from "./numpy-sum";

export const DEFAULT_ALPHA = 0.1;
/** MAPIE's machine-precision allowance (EPSILON): how far a class's score may pass the threshold and still be in the
 *  set, and how far a residual added back to its prediction may miss the value it came from. */
const MAPIE_EPSILON = 1e-8;
/** MAPIE's relative tolerance on a row of class probabilities summing to 1 (check_proba_normalized). */
const SUM_TOLERANCE = 1e-5;

/** MAPIE refuses α unless the n calibration scores reach both 1/α and 1/(1 − α) (_check_alpha_and_n_samples),
 *  stricter than the threshold's rank existing. */
export const hasEnoughScores = (count: number, alpha: number): boolean => count >= Math.max(1 / alpha, 1 / (1 - alpha));

/** A row of class probabilities whose sum is 1 within MAPIE's tolerance, summed as NumPy sums it so a row at the
 *  tolerance's edge is judged as MAPIE judges it. */
export const isNormalized = (row: readonly number[]): boolean => Math.abs(numpySum(row) - 1) <= SUM_TOLERANCE;

/** The ⌈(1 − α)(n + 1)⌉-th smallest score, or undefined when that passes the n scores. */
export function conformalThreshold(scores: readonly number[], alpha: number): number | undefined {
  const rank = Math.ceil((1 - alpha) * (scores.length + 1));
  return rank > scores.length ? undefined : scores.toSorted((left, right) => left - right)[rank - 1];
}

/** Whether each residual y − ŷ, added back to ŷ, gives y within MAPIE's allowance (its consistency check): a residual
 *  rounded away, as of −1 from 1E17, would shrink the interval below its coverage, so MAPIE refuses. */
const residualsAreExact = (actual: readonly number[], predicted: readonly number[]): boolean =>
  actual.every((value, at) => {
    const prediction = predicted[at] ?? 0;
    return Math.abs(prediction + (value - prediction) - value) <= MAPIE_EPSILON;
  });

/** Each new prediction ± the threshold of the absolute residuals; undefined where MAPIE refuses. */
export function splitIntervals(
  actual: readonly number[],
  predicted: readonly number[],
  fresh: readonly number[],
  alpha: number,
): [number, number][] | undefined {
  if (!residualsAreExact(actual, predicted)) return undefined;
  const threshold = conformalThreshold(
    actual.map((value, at) => Math.abs(value - (predicted[at] ?? 0))),
    alpha,
  );
  return threshold === undefined ? undefined : fresh.map((prediction) => [prediction - threshold, prediction + threshold]);
}

/** The widening of each side of a quantile band, as ConformalizedQuantileRegressor widens it: by default each side
 *  by the threshold, at α/2, of how far the calibration values fall below the lower band or above the upper one, since
 *  each tail may miss alone; symmetric, both by the one threshold at α of the larger of the two. */
function bandThresholds(below: readonly number[], above: readonly number[], alpha: number, symmetric: boolean): (number | undefined)[] {
  if (!symmetric) return [conformalThreshold(below, alpha / 2), conformalThreshold(above, alpha / 2)];
  const both = conformalThreshold(
    below.map((gap, at) => Math.max(gap, above[at] ?? gap)),
    alpha,
  );
  return [both, both];
}

/** Each new quantile band widened by bandThresholds. */
export function quantileIntervals(
  actual: readonly number[],
  bands: readonly (readonly number[])[],
  fresh: readonly (readonly number[])[],
  alpha: number,
  symmetric: boolean,
): [number, number][] | undefined {
  const below = actual.map((value, at) => (bands[at]?.[0] ?? 0) - value);
  const above = actual.map((value, at) => value - (bands[at]?.[1] ?? 0));
  const [lower, upper] = bandThresholds(below, above, alpha, symmetric);
  if (lower === undefined || upper === undefined) return undefined;
  return fresh.map(([low = 0, high = 0]) => [low - lower, high + upper]);
}

/** For each new row of class probabilities, whether each class is in its set: 1 − p within the threshold of the
 *  calibration scores 1 − p(true class), classes counted from 0. */
export function predictionSets(
  labels: readonly number[],
  probabilities: readonly (readonly number[])[],
  fresh: readonly (readonly number[])[],
  alpha: number,
): boolean[][] | undefined {
  const threshold = conformalThreshold(
    labels.map((label, at) => 1 - (probabilities[at]?.[label] ?? 0)),
    alpha,
  );
  return threshold === undefined ? undefined : fresh.map((row) => row.map((probability) => 1 - probability - threshold <= MAPIE_EPSILON));
}
