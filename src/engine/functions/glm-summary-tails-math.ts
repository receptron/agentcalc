/**
 * The tails a binomial log-link fit's summary takes, row by row. Beside #675's rows (counts that carry digits 1 − y
 * lost, all-success rows), a row also takes its tails where q − f holds the residual y − μ lost to μ's rounding: the
 * fitted mean falls between two doubles. Where the fit is saturated over its groups of equal design rows, each group's
 * maximum is its own weighted mean, and its rows' residuals come from the failure shares' differences about it, as the
 * null model's do, so no rounded mean is read. Pure.
 */

import { failureOf, tailsOf, type Tails, UPPER_HALF } from "./glm-tail-math";

/** Each row's tails, or undefined where it keeps main's arithmetic. */
export type RowTails = readonly (Tails | undefined)[];

/** Data as the summary reads it: outcomes, the counts' failure shares and the weights. */
interface SummaryShares {
  ys: readonly number[];
  failures?: readonly number[];
  weights: readonly number[];
}

// −expm1's own rounding of q, in its ulps, beside the predictor's.
const EXPM1_ROUNDING_ULPS = 1;
// The share of q − f that y − μ must miss it by, beyond q − f's rounding: past it y − μ has lost half of its digits.
const RESIDUAL_LOSS_SHARE = Math.sqrt(Number.EPSILON);

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

/** A row's shares both above ½ and both failure shares positive, where q − f and y − μ are the same residual. */
const upperShares = (y: number, mean: number, observed: number, fitted: number): boolean => mean > UPPER_HALF && y > UPPER_HALF && observed > 0 && fitted > 0;

/** Whether q − f holds the residual y − μ lost: past q's rounding (the predictor's through dq/dη = −μ, and −expm1's),
 *  and y − μ missing it by more than that rounding and RESIDUAL_LOSS_SHARE of it. At an exact fit q − f is that
 *  rounding alone, and y − μ is kept. */
function residualRecovers(y: number, mean: number, observed: number, fitted: number, predictorRounding: number): boolean {
  const residual = fitted - observed;
  const rounding = mean * predictorRounding + EXPM1_ROUNDING_ULPS * Number.EPSILON * fitted;
  const lost = Math.abs(residual - (y - mean)) > Math.max(rounding, RESIDUAL_LOSS_SHARE * Math.abs(residual));
  return upperShares(y, mean, observed, fitted) && Math.abs(residual) > rounding && lost;
}

/** Each row's tails in a fit with fitted failure shares `fitted`, means `means` and linear-predictor roundings
 *  `predictorRoundings`: #675's, and where q − f holds the residual y − μ lost. That is decided once for all rows
 *  sharing a fitted share, so the rows about one fitted mean take one arithmetic, whichever side of it they lie. */
export function fittedTails(data: SummaryShares, fitted: readonly number[], means: readonly number[], predictorRoundings: readonly number[]): RowTails {
  const rows = data.ys.map((_, row) => row);
  const at = (row: number): [number, number, number, number] => [data.ys[row] ?? Number.NaN, means[row] ?? 1, failureOf(data, row), fitted[row] ?? Number.NaN];
  const recovers = (row: number): boolean => residualRecovers(...at(row), predictorRoundings[row] ?? Number.NaN);
  const recovering = new Set(rows.filter(recovers).map((row) => fitted[row]));
  const recovered = (row: number): Tails | undefined => {
    const [y, mean, observed, share] = at(row);
    return recovering.has(share) && upperShares(y, mean, observed, share) ? { observed, fitted: share } : undefined;
  };
  return rows.map((row) => tailsOf(data, fitted, row, means[row] ?? 1) ?? recovered(row));
}

/** Values' common value where they share one, which a weighted mean of rounded sums need not give back; else their
 *  mean, each weighted by its weight. */
export const sharedOrMean = (values: readonly number[], weights: readonly number[]): number =>
  values.every((value) => value === values[0]) ? (values[0] ?? Number.NaN) : sum(values.map((value, row) => value * (weights[row] ?? 1))) / sum(weights);

/** A row's group maximum: the group's mean and failure share, whether its rows share both, and the row's tails at it. */
export interface GroupMaximum {
  mean: number;
  failure: number;
  shared: boolean;
  tail: Tails | undefined;
}

/** The rows grouped by their design row, in first-seen order. */
function designGroups(design: readonly (readonly number[])[], rowCount: number): number[][] {
  const groups = new Map<string, number[]>();
  Array.from({ length: rowCount }, (_, row) => row).forEach((row) => {
    const key = JSON.stringify(design.map((column) => column[row]));
    groups.set(key, [...(groups.get(key) ?? []), row]);
  });
  return [...groups.values()];
}

/** Each row's group maximum where the fit is saturated over its groups of equal design rows (as many groups as
 *  coefficients), so each group's maximum is its own weighted mean; null for any other fit or without failure shares. */
export function groupMaxima(data: SummaryShares, design: readonly (readonly number[])[], coefficientCount: number): GroupMaximum[] | null {
  const groups = designGroups(design, data.ys.length);
  if (data.failures === undefined || groups.length !== coefficientCount) return null;
  const maxima: GroupMaximum[] = [];
  groups.forEach((rows) => {
    const pick = (values: readonly number[]): number[] => rows.map((row) => values[row] ?? Number.NaN);
    const group = { ys: pick(data.ys), failures: pick(data.failures ?? []), weights: pick(data.weights) };
    const failure = sharedOrMean(group.failures, group.weights);
    const shared = group.ys.every((y) => y === group.ys[0]) && group.failures.every((share) => share === group.failures[0]);
    const [mean, tails] = [sharedOrMean(group.ys, group.weights), centeredTails(group, failure)];
    rows.forEach((row, k) => (maxima[row] = { mean, failure, shared, tail: tails[k] }));
  });
  return maxima;
}

/** Each row's tails at the failure shares' weighted mean `failureMean`, its residual q̄ − f as (q̄ − failureMean) −
 *  (f − failureMean): the first the weighted mean of the shares' differences from failureMean, so the mean's own
 *  rounding is kept. */
export function centeredTails(data: SummaryShares, failureMean: number): Tails[] {
  const failures = data.ys.map((_, row) => failureOf(data, row));
  const offset = sum(failures.map((failure, row) => (data.weights[row] ?? 1) * (failure - failureMean))) / sum(data.weights);
  return failures.map((observed) => ({ observed, fitted: failureMean, residual: offset - (observed - failureMean) }));
}
