/**
 * The tails a binomial log-link fit's summary takes, row by row. Beside #675's rows (counts that carry digits 1 − y
 * lost, all-success rows), a row also takes its tails where q − f holds the residual y − μ lost to μ's rounding: the
 * fitted mean falls between two doubles. Where the counts fix the fit's maximum (each group of equal design rows its own
 * coefficient, or every group sharing one share beside a constant column), each row's mean, failure share and residual
 * come from the counts exactly, rounded once, so no rounded mean or share is read. Pure.
 */

import { failureOf, tailsOf, type Tails, UPPER_HALF } from "./glm-tail-math";
import { nearestOf, type Rational, ratio } from "./exactRational";
import { dyadicOf } from "./dyadic-sum-math";

/** Each row's tails, or undefined where it keeps main's arithmetic. */
export type RowTails = readonly (Tails | undefined)[];

/** Data as the summary reads it: outcomes, the counts' failure shares, the weights (the trials) and the successes. */
interface SummaryShares {
  ys: readonly number[];
  failures?: readonly number[];
  weights: readonly number[];
  successes?: readonly number[];
}

// −expm1's own rounding of q, in its ulps, beside the predictor's.
const EXPM1_ROUNDING_ULPS = 1;
// The share of q − f that y − μ must miss it by, beyond q − f's rounding: past it y − μ has lost half of its digits.
const RESIDUAL_LOSS_SHARE = Math.sqrt(Number.EPSILON);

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

/** A row's mean and failure share at the fit's maximum, each rounded once from the counts, and its tails there. */
export interface KnownMaximum {
  mean: number;
  failure: number;
  tail: Tails;
}

/** The rows grouped by their design row, in first-seen order. */
function designGroups(design: readonly (readonly number[])[], rowCount: number): number[][] {
  const groups = new Map<string, number[]>();
  Array.from({ length: rowCount }, (_, row) => row).forEach((row) => {
    const key = JSON.stringify(design.map((column) => column[row]));
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [row]);
    else group.push(row);
  });
  return [...groups.values()];
}

/** Doubles as integers over the smallest power of two among the nonzero ones, exactly, so their ratios are the
 *  doubles' and the integers stay as short as the doubles' spread allows. */
function onCommonPower(values: readonly number[]): bigint[] {
  const dyadics = values.map(dyadicOf);
  const powers = dyadics.filter(({ integer }) => integer !== 0n).map(({ power }) => power);
  const least = powers.reduce((smallest, power) => Math.min(smallest, power), powers[0] ?? 0);
  return dyadics.map(({ integer, power }) => (integer === 0n ? 0n : integer << BigInt(power - least)));
}

const total = (values: readonly bigint[]): bigint => values.reduce((sum, value) => sum + value, 0n);

/** The rows' pooled share Σs / ΣT, exactly. */
export function pooledShare(successes: readonly number[], trials: readonly number[], rows: readonly number[]): Rational {
  const integers = onCommonPower(rows.flatMap((row) => [successes[row] ?? Number.NaN, trials[row] ?? Number.NaN]));
  return ratio(total(integers.filter((_, at) => at % 2 === 0)), total(integers.filter((_, at) => at % 2 === 1)));
}

/** Whether a share lies strictly between 0 and 1, where a mean and a failure share are both positive. */
const inside = (share: Rational): boolean => share.numerator > 0n && share.numerator < share.denominator;

/** Whether two shares are equal, by their cross products. */
const sameShare = (a: Rational, b: Rational): boolean => a.numerator * b.denominator === b.numerator * a.denominator;

/** Whether a design column is one nonzero entry throughout, so one coefficient moves every mean alike. */
const hasConstantColumn = (design: readonly (readonly number[])[]): boolean =>
  design.some((column) => column[0] !== 0 && column.every((entry) => entry === column[0]));

/** A row's mean, failure share and tails at the share `share`, each rounded once from the exact counts: f = (T − s)/T,
 *  q = 1 − share and the residual q − f = s/T − share. */
export function exactMaximum(successes: number, trials: number, share: Rational): KnownMaximum {
  const [count = 0n, trialCount = 1n] = onCommonPower([successes, trials]);
  const { numerator, denominator } = share;
  const observed = nearestOf(ratio(trialCount - count, trialCount), 0);
  const fitted = nearestOf(ratio(denominator - numerator, denominator), 0);
  const residual = nearestOf(ratio(count * denominator - numerator * trialCount, trialCount * denominator), 0);
  return { mean: nearestOf(share, 0), failure: fitted, tail: { observed, fitted, residual } };
}

/** Whether the counts fix the fit's maximum at each group's pooled share `shares`: every group its own coefficient (as
 *  many groups as coefficients), or one share every group shares beside a constant column. Not where a share is 0 or 1,
 *  which a log-link fit only approaches. */
function sharesFixFit(shares: readonly Rational[], design: readonly (readonly number[])[], coefficientCount: number): boolean {
  const [first] = shares;
  if (first === undefined || !shares.every(inside)) return false;
  return shares.length === coefficientCount || (hasConstantColumn(design) && shares.every((share) => sameShare(share, first)));
}

/** Each row's maximum where the counts fix the fit's (see sharesFixFit); null for any other fit or without counts. */
export function knownMaxima(data: SummaryShares, design: readonly (readonly number[])[], coefficientCount: number): KnownMaximum[] | null {
  const { successes, weights } = data;
  if (successes === undefined) return null;
  const groups = designGroups(design, data.ys.length).map((rows) => ({ rows, share: pooledShare(successes, weights, rows) }));
  const shares = groups.map(({ share }) => share);
  if (!sharesFixFit(shares, design, coefficientCount)) return null;
  const maxima: KnownMaximum[] = [];
  groups.forEach(({ rows, share }) => rows.forEach((row) => (maxima[row] = exactMaximum(successes[row] ?? Number.NaN, weights[row] ?? Number.NaN, share))));
  return maxima;
}
