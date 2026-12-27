/**
 * A binomial share's two tails where its mean is near 1 under the log link: the failure share from the counts and the
 * fitted failure share from η, each of which 1 − y and 1 − μ would round away. Pure.
 */

import { log1pmx } from "./log1pmx";

// Above this share a mean's failure share is the smaller, and the one 1 − μ would lose.
export const UPPER_HALF = 0.5;

/** A row's observed failure share and its fitted one. */
export interface Tails {
  observed: number;
  fitted: number;
}

/** Each row's fitted failure share, or null where the model forms 1 − μ from the mean. */
export type FittedFailures = readonly number[] | null;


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

/** A row's observed failure share where its counts carry digits 1 − y lost; else undefined, and the row keeps main's
 *  arithmetic throughout, which at an exact fit agrees to the last bit where q from a rounded η would not. */
export const gatedFailure = (data: Shares, row: number): number | undefined => (countsCarryFailure(data, row) ? failureOf(data, row) : undefined);

/** Each row's fitted failure share where its counts carry digits 1 − y lost, else undefined. */
export const gatedFitted = (data: Shares, fitted: FittedFailures): GatedFailures =>
  fitted === null ? null : data.ys.map((_, row) => (countsCarryFailure(data, row) ? fitted[row] : undefined));

/** Each row's fitted failure share, or undefined where the row keeps 1 − μ; null where the model forms none. */
export type GatedFailures = readonly (number | undefined)[] | null;

/** Whether 1 − μ misses the fitted failure share q by more than TAIL_LOSS_SHARE of it. */
const complementLoses = (mean: number, fitted: number): boolean => Math.abs(1 - mean - fitted) > TAIL_LOSS_SHARE * fitted;

// A fitted failure share's rounding from η, in its own ulps: a guard, not a proved bound.
const FITTED_ROUNDING_ULPS = 8;

/** Whether q − f holds the residual y − μ with digits y − μ lost: above ½, past q's own rounding, and away from y − μ
 *  by more than TAIL_LOSS_SHARE of itself. At an exact fit q − f is q's rounding alone and y − μ is kept. */
function residualRecovers(y: number, mean: number, observed: number, fitted: number): boolean {
  const residual = fitted - observed;
  const rounding = FITTED_ROUNDING_ULPS * Number.EPSILON * Math.max(fitted, observed);
  const above = mean > UPPER_HALF && y > UPPER_HALF && observed > 0 && fitted > 0;
  return above && Math.abs(residual) > rounding && Math.abs(residual - (y - mean)) > Math.max(rounding, TAIL_LOSS_SHARE * Math.abs(residual));
}

/** A row's tails beside a fitted failure share: both shares where its counts carry digits 1 − y lost, or where q − f
 *  holds the residual y − μ lost; for an all-success row, its exact 0 beside q where 1 − μ loses q; elsewhere
 *  undefined, main's arithmetic. */
function rowTails(data: Shares, row: number, mean: number, fitted: number): Tails | undefined {
  const observed = failureOf(data, row);
  if (countsCarryFailure(data, row)) return { observed, fitted };
  if (data.failures === undefined) return undefined;
  if (observed === 0) return complementLoses(mean, fitted) ? { observed, fitted } : undefined;
  return residualRecovers(data.ys[row] ?? Number.NaN, mean, observed, fitted) ? { observed, fitted } : undefined;
}

/** A row's tails for the summary, as rowTails with the fit's failure share; none where the model forms none. */
export const tailsOf = (data: Shares, fitted: FittedFailures, row: number, mean: number): Tails | undefined =>
  fitted === null ? undefined : rowTails(data, row, mean, fitted[row] ?? Number.NaN);

/** The null model's tails for a row, as rowTails with the null model's mean and failure share. */
export const nullTailsOf = (data: Shares, row: number, mean: number, failure: number): Tails | undefined => rowTails(data, row, mean, failure);

/** The two half deviances T·y·ln(y/μ) − T(y − μ) and T·f·ln(f/q) − T(f − q) of a share above ½ from d = q − f, so
 *  neither reads the rounded mean: −T·y·log1pmx(−d/y) − T·f·log1pmx(d/f), the failure side T·q at f = 0. */
export function tailedHalfDeviances(y: number, weight: number, tails: Tails): number {
  const difference = tails.fitted - tails.observed;
  const success = -weight * y * log1pmx(-difference / y);
  const failure = tails.observed === 0 ? weight * tails.fitted : -weight * tails.observed * log1pmx(difference / tails.observed);
  // Each side is at least 0; abs keeps a side of −0 from printing as −0.
  return Math.abs(success) + Math.abs(failure);
}

/** (y − μ)² / (μ(1 − μ)) for one trial, the residual from the failure shares above ½, the variance from both tails. */
export function tailedPearsonPart(y: number, mean: number, tails: Tails): number {
  const residual = mean > UPPER_HALF ? tails.fitted - tails.observed : y - mean;
  return residual ** 2 / (mean * tails.fitted);
}

/** Failure shares (T − s)/T from success counts and trials: T − s is exact where s is at least half of T (Sterbenz),
 *  and below half 1 − s/T loses nothing. */
export function failureShares(successes: readonly number[], trials: readonly number[]): number[] {
  return successes.map((count, row) => {
    const total = trials[row] ?? 1;
    return count >= UPPER_HALF * total ? (total - count) / total : 1 - count / total;
  });
}
