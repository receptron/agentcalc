/**
 * A binomial log-link fit's summary where the counts fix its maximum: each group of equal design rows its own
 * coefficient, or a constant column whose pooled share zeroes every column's score. There each row's mean, failure
 * shares and residual come from the counts exactly, rounded once, so no rounded mean or share is read where the
 * fitted mean falls between two doubles; and the log-likelihood the fit gains over the null model is formed from the
 * shares' exact difference. Any other fit keeps main's arithmetic. Pure.
 */

import { tailedHalfDeviances, type Tails } from "./glm-tail-math";
import { nearestOf, type Rational, ratio } from "./exactRational";
import { dyadicOf } from "./dyadic-sum-math";

/** Each row's tails, or undefined where it keeps main's arithmetic. */
export type RowTails = readonly (Tails | undefined)[];

/** Data as the summary reads it: outcomes, the weights (the trials) and the success counts. */
interface SummaryShares {
  ys: readonly number[];
  weights: readonly number[];
  successes?: readonly number[];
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

/** The likelihood gain of a share at the maximum over the pooled one, as a function of a row's trials: their KL
 *  divergence times the trials, as the two half deviances between them from their exact difference, weighted before
 *  a gap too small to square underflows. */
function gainOver(share: Rational, pooled: Rational): (trials: number) => number {
  const gap = ratio(share.numerator * pooled.denominator - pooled.numerator * share.denominator, share.denominator * pooled.denominator);
  const residual = nearestOf(gap, 0);
  const tails = { observed: complementOf(share), fitted: complementOf(pooled), residual };
  const [y, mean] = [nearestOf(share, 0), nearestOf(pooled, 0)];
  return (trials) => tailedHalfDeviances(y, mean, trials, tails, residual);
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
    const gainAt = gainOver(share, pooled);
    return rows.map((row) => gainAt(weights[row] ?? 0));
  });
  return { maxima, likelihoodGain: gains.reduce((sum, gain) => sum + gain, 0) };
}
