/**
 * A binomial share's two tails where its mean is near 1 under the log link: the failure share from the counts and the
 * fitted failure share from η, each of which 1 − y and 1 − μ would round away. Pure.
 */

/** A row's observed failure share and its fitted one. */
export interface Tails {
  observed: number;
  fitted: number;
}

/** Each row's fitted failure share, or null where the model forms 1 − μ from the mean. */
export type FittedFailures = readonly number[] | null;

// Above this share a mean's failure share is the smaller, and the one 1 − μ would lose.
const HALF = 0.5;

/** Data as a fit reads it: outcomes and, where the counts give them, failure shares. */
interface Shares {
  ys: readonly number[];
  failures?: readonly number[];
}

/** A row's observed failure share: from the counts where they give it, else 1 − y. */
export const failureOf = (data: Shares, row: number): number => data.failures?.[row] ?? 1 - (data.ys[row] ?? Number.NaN);

/** A row's tails where the fit takes its fitted failure shares from η, else undefined. */
export const tailsOf = (data: Shares, fitted: FittedFailures, row: number): Tails | undefined =>
  fitted === null ? undefined : { observed: failureOf(data, row), fitted: fitted[row] ?? Number.NaN };

/** (y − μ)² / (μ(1 − μ)) for one trial, the residual from the failure shares above ½, the variance from both tails. */
export function tailedPearsonPart(y: number, mean: number, tails: Tails): number {
  const residual = mean > HALF ? tails.fitted - tails.observed : y - mean;
  return residual ** 2 / (mean * tails.fitted);
}

/** Failure shares (T − s)/T from success counts and trials: T − s is exact where s is at least half of T (Sterbenz),
 *  and below half 1 − s/T loses nothing. */
export function failureShares(successes: readonly number[], trials: readonly number[]): number[] {
  return successes.map((count, row) => {
    const total = trials[row] ?? 1;
    return count >= HALF * total ? (total - count) / total : 1 - count / total;
  });
}

/** Means and fitted failure shares where each row whose fitted share q lies within its own rounding of the observed
 *  share f takes y and f themselves: q from a rounded predictor misses an exact fit by μ·δη, and a row's trials, past
 *  any size, magnify that miss into a residual the fit does not have. δη is the predictor's rounding. */
export function snappedShares(
  data: Shares,
  means: readonly number[],
  fitted: readonly number[],
  roundings: readonly number[],
): { means: number[]; fitted: number[] } {
  const snapped = fitted.map((share, row) => {
    const observed = failureOf(data, row);
    const room = (means[row] ?? Number.NaN) * (roundings[row] ?? Number.NaN) + Number.EPSILON * share;
    return Math.abs(share - observed) <= room;
  });
  return {
    means: means.map((mean, row) => (snapped[row] === true ? (data.ys[row] ?? Number.NaN) : mean)),
    fitted: fitted.map((share, row) => (snapped[row] === true ? failureOf(data, row) : share)),
  };
}
