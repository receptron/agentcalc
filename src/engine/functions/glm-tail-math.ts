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

// The share of f that 1 − y must miss it by before a row's summary takes its tails: past it 1 − y has lost half of f's
// digits, and below it a row's tails would only trade one rounding for another, which a row's trials magnify alike.
const TAIL_LOSS_SHARE = Math.sqrt(Number.EPSILON);

/** Whether a row's failure share from its counts differs from 1 − y by more than TAIL_LOSS_SHARE of itself. */
export const countsCarryFailure = (data: Shares, row: number): boolean => {
  const failure = failureOf(data, row);
  return Math.abs(failure - (1 - (data.ys[row] ?? Number.NaN))) > TAIL_LOSS_SHARE * failure;
};

/** A row's tails for the summary where the fit takes its fitted failure shares from η and the counts carry digits 1 − y
 *  lost; elsewhere undefined, so such a row keeps 1 − y and 1 − μ, which agree to the last bit at an exact fit, where q
 *  from a rounded η would not, and trials past any size would magnify the difference. */
export const tailsOf = (data: Shares, fitted: FittedFailures, row: number): Tails | undefined =>
  fitted === null || !countsCarryFailure(data, row) ? undefined : { observed: failureOf(data, row), fitted: fitted[row] ?? Number.NaN };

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
