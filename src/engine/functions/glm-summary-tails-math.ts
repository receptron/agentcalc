/**
 * The tails a binomial log-link fit's summary takes, row by row. Beside #675's rows (counts that carry digits 1 − y
 * lost, all-success rows), a row also takes its tails where q − f holds the residual y − μ lost to μ's rounding: the
 * fitted mean falls between two doubles. Where the counts fix the fit's maximum (each group of equal design rows its own
 * coefficient, or every group sharing one share beside a constant column), each row's mean, failure share and residual
 * come from the counts exactly, rounded once, so no rounded mean or share is read. Pure.
 */

import { failureOf, tailedHalfDeviances, tailsOf, type Tails, UPPER_HALF } from "./glm-tail-math";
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
 *  sharing a fitted share, so the rows about one fitted mean take one arithmetic, whichever side of it they lie. A fit
 *  whose every mean is its row's share is exact as far as μ reads, and q's distance then is the coefficients' error. */
export function fittedTails(data: SummaryShares, fitted: readonly number[], means: readonly number[], predictorRoundings: readonly number[]): RowTails {
  const rows = data.ys.map((_, row) => row);
  const at = (row: number): [number, number, number, number] => [data.ys[row] ?? Number.NaN, means[row] ?? 1, failureOf(data, row), fitted[row] ?? Number.NaN];
  const exact = rows.every((row) => means[row] === data.ys[row]);
  const recovers = (row: number): boolean => !exact && residualRecovers(...at(row), predictorRoundings[row] ?? Number.NaN);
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

/** The rows 0 to count − 1. */
const rowsUpTo = (count: number): number[] => Array.from({ length: count }, (_, row) => row);

/** The rows grouped by their design row, in first-seen order. */
function designGroups(design: readonly (readonly number[])[], rowCount: number): number[][] {
  const groups = new Map<string, number[]>();
  rowsUpTo(rowCount).forEach((row) => {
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

/** The rows' success counts and trials as integers over one power of two, exactly. */
function countIntegers(successes: readonly number[], trials: readonly number[], rows: readonly number[]): { counts: bigint[]; totals: bigint[] } {
  const integers = onCommonPower(rows.flatMap((row) => [successes[row] ?? Number.NaN, trials[row] ?? Number.NaN]));
  return { counts: integers.filter((_, at) => at % 2 === 0), totals: integers.filter((_, at) => at % 2 === 1) };
}

/** The rows' pooled share Σs / ΣT, exactly. */
export function pooledShare(successes: readonly number[], trials: readonly number[], rows: readonly number[]): Rational {
  const { counts, totals } = countIntegers(successes, trials, rows);
  return ratio(total(counts), total(totals));
}

/** Whether every column's score Σx·(s − T·share) is exactly 0 at a common mean `share`, which is then a stationary
 *  point of the likelihood (the log link's factor 1/(1 − μ) is common to every row there). */
function scoresVanish(design: readonly (readonly number[])[], successes: readonly number[], trials: readonly number[], share: Rational): boolean {
  const { counts, totals } = countIntegers(successes, trials, rowsUpTo(successes.length));
  const residuals = counts.map((count, row) => count * share.denominator - share.numerator * (totals[row] ?? 0n));
  return design.every((column) => total(onCommonPower(column).map((entry, row) => entry * (residuals[row] ?? 0n))) === 0n);
}

/** Whether a share lies strictly between 0 and 1, where a mean and a failure share are both positive. */
const inside = (share: Rational): boolean => share.numerator > 0n && share.numerator < share.denominator;

/** Whether a design column is one nonzero entry throughout, so one coefficient moves every mean alike. */
const hasConstantColumn = (design: readonly (readonly number[])[]): boolean =>
  design.some((column) => column[0] !== 0 && column.every((entry) => entry === column[0]));

/** 1 − share, rounded once. */
const complementOf = ({ numerator, denominator }: Rational): number => nearestOf(ratio(denominator - numerator, denominator), 0);

/** A row's mean, failure share and tails at the share `share`, each rounded once from the exact counts: f = (T − s)/T,
 *  q = 1 − share and the residual q − f = s/T − share. */
export function exactMaximum(successes: number, trials: number, share: Rational): KnownMaximum {
  const [count = 0n, trialCount = 1n] = onCommonPower([successes, trials]);
  const { numerator, denominator } = share;
  const observed = nearestOf(ratio(trialCount - count, trialCount), 0);
  const fitted = complementOf(share);
  const residual = nearestOf(ratio(count * denominator - numerator * trialCount, trialCount * denominator), 0);
  return { mean: nearestOf(share, 0), failure: fitted, tail: { observed, fitted, residual } };
}

/** The fit's maximum where the counts fix it: each row's maximum, and the log-likelihood the fit gains over the null
 *  model, Σ T·(KL of the row's share at the maximum from the pooled share), formed from their exact difference. */
export interface KnownFit {
  maxima: KnownMaximum[];
  likelihoodGain: number;
}

/** A group of rows and its share at the fit's maximum. */
interface FitGroup {
  rows: number[];
  share: Rational;
}

/** Data with its success counts, as the known maximum reads it. */
interface CountShares extends SummaryShares {
  successes: readonly number[];
}

/** The groups' shares at the fit's maximum where the counts fix it: each group's own pooled share where every group has
 *  its own coefficient (as many groups as coefficients), or the pooled share throughout where a constant column can
 *  realize it and every column's score vanishes there; else null. Null too where a share is 0 or 1, which a log-link
 *  fit only approaches. */
function fixedGroups(data: CountShares, design: readonly (readonly number[])[], coefficientCount: number, pooled: Rational): FitGroup[] | null {
  const groups = designGroups(design, data.ys.length).map((rows) => ({ rows, share: pooledShare(data.successes, data.weights, rows) }));
  if (groups.length === coefficientCount) return groups.every(({ share }) => inside(share)) ? groups : null;
  const constantFit = hasConstantColumn(design) && scoresVanish(design, data.successes, data.weights, pooled);
  return constantFit ? groups.map(({ rows }) => ({ rows, share: pooled })) : null;
}

/** The likelihood gain per trial of a share at the maximum over the pooled one: their KL divergence, as the two half
 *  deviances between them from their exact difference. */
function gainPerTrial(share: Rational, pooled: Rational): number {
  const gap = ratio(share.numerator * pooled.denominator - pooled.numerator * share.denominator, share.denominator * pooled.denominator);
  const tails = { observed: complementOf(share), fitted: complementOf(pooled), residual: nearestOf(gap, 0) };
  return tailedHalfDeviances(nearestOf(share, 0), nearestOf(pooled, 0), 1, tails);
}

/** The fit's maximum where the counts fix it (see fixedGroups); null for any other fit or without counts. */
export function knownFit(data: SummaryShares, design: readonly (readonly number[])[], coefficientCount: number): KnownFit | null {
  const { successes, weights } = data;
  if (successes === undefined) return null;
  const pooled = pooledShare(successes, weights, rowsUpTo(data.ys.length));
  const groups = inside(pooled) ? fixedGroups({ ...data, successes }, design, coefficientCount, pooled) : null;
  if (groups === null) return null;
  const maxima: KnownMaximum[] = [];
  groups.forEach(({ rows, share }) => rows.forEach((row) => (maxima[row] = exactMaximum(successes[row] ?? Number.NaN, weights[row] ?? Number.NaN, share))));
  // Row by row, so trials whose total passes the doubles still give a group without gain 0, not ∞ · 0.
  const gains = groups.flatMap(({ rows, share }) => {
    const perTrial = gainPerTrial(share, pooled);
    return rows.map((row) => (weights[row] ?? 0) * perTrial);
  });
  return { maxima, likelihoodGain: gains.reduce((sum, gain) => sum + gain, 0) };
}
