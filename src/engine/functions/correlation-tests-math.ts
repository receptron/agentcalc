/**
 * CORREL.TEST's rules: the two-sided p value of a Pearson, Spearman or Kendall correlation under no
 * association, as scipy.stats' pearsonr, spearmanr and kendalltau answer it by default.
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { correlation } from "./analysis-math";
import { sharperComplement, type CorrelationComplement } from "./correlation-complement-math";
import { kendall, kendallTotals, spearman } from "./descriptive-math";
import { normalUpperTail } from "./distribution-math";
import type { NumericPairs } from "./numericPairs";
import { regularizedBetaFromLogs } from "./special-functions";
import { withinSignedUnitInterval } from "./unitInterval";

type Result = number | SpreadsheetError;

export type CorrelationMethod = "pearson" | "spearman" | "kendall";
export const CORRELATION_METHODS: readonly CorrelationMethod[] = ["pearson", "spearman", "kendall"];

const COEFFICIENTS: Record<CorrelationMethod, (pairs: NumericPairs) => Result> = { pearson: correlation, spearman, kendall };

/** The coefficient a method measures: CORREL, SPEARMAN or KENDALL. */
export const correlationCoefficient = (method: CorrelationMethod): ((pairs: NumericPairs) => Result) => COEFFICIENTS[method];

const PAIRS_WITHOUT_FREEDOM = 2;
// scipy takes Kendall's p from the exact null distribution for untied samples up to this size.
const KENDALL_EXACT_SIZE = 33;

/** ln(1 − r²) and ln r²: from `complement` (1 − r² itself) where it is given, else through r's logs. */
function tailLogs(r: number, complement: CorrelationComplement | undefined): [number, number] {
  if (complement !== undefined) return [complement.logarithm, Math.log1p(-complement.value)];
  const clamped = withinSignedUnitInterval(r);
  return [Math.log1p(clamped) + Math.log1p(-clamped), 2 * Math.log(Math.abs(clamped))];
}

/** The two-sided p of a correlation r over n pairs, I_{1−r²}((n − 2)/2, ½): Student's t with n − 2
 *  degrees of freedom at t = r·√((n − 2)/(1 − r²)), taken through logs so 1 − r² keeps its digits; given
 *  `complement`, 1 − r² known to more digits than r, from that. */
export function correlationTail(r: number, n: number, complement?: CorrelationComplement): number {
  const [logComplement, logSquare] = tailLogs(r, complement);
  return regularizedBetaFromLogs(logComplement, logSquare, (n - PAIRS_WITHOUT_FREEDOM) / 2, 0.5);
}

/** Pearson's p, which scipy defines as 1 for two pairs (r is then ±1 whatever the data). */
function pearsonProbability(pairs: NumericPairs): Result {
  const r = correlation(pairs);
  if (isSpreadsheetErrorValue(r)) return r;
  return pairs.ys.length === PAIRS_WITHOUT_FREEDOM ? 1 : correlationTail(r, pairs.ys.length, sharperComplement(pairs, r));
}

/** Spearman's p from the t distribution of its rho; two pairs leave no degrees of freedom (scipy's NaN). */
function spearmanProbability(pairs: NumericPairs): Result {
  const rho = spearman(pairs);
  if (isSpreadsheetErrorValue(rho)) return rho;
  return pairs.ys.length === PAIRS_WITHOUT_FREEDOM ? DIV_ZERO_ERROR : correlationTail(rho, pairs.ys.length);
}

const factorial = (n: number): number => Array.from({ length: n }, (_, index) => index + 1).reduce((product, k) => product * k, 1);

/** How many orderings of n untied points have exactly k discordant pairs, for k = 0..most:
 *  M(j, k) = Σ M(j − 1, k − i) over i < j, as running sums. */
function inversionCounts(n: number, most: number): number[] {
  const start: number[] = Array.from({ length: most + 1 }, (_, k) => (k === 0 ? 1 : 0));
  return Array.from({ length: n - 1 }, (_, index) => index + 2).reduce((counts, j) => {
    const running = counts.reduce<number[]>((sums, count) => {
      sums.push((sums.at(-1) ?? 0) + count);
      return sums;
    }, []);
    return running.map((sum, k) => (k >= j ? sum - (running[k - j] ?? 0) : sum));
  }, start);
}

/** Kendall's exact two-sided p for n untied points with `fewer` the smaller of the concordant and
 *  discordant counts: twice the share of orderings at least that far from the middle, at most 1.
 *  Past the n where n! overflows the share is 0, as scipy answers; one pair out of order is
 *  2 / (n − 1)!, which scipy keeps one size further. */
export function kendallExactTail(n: number, fewer: number): number {
  if (n <= PAIRS_WITHOUT_FREEDOM) return 1;
  if (fewer === 1) return 2 / factorial(n - 1);
  const atMost = inversionCounts(n, fewer).reduce((sum, count) => sum + count, 0);
  return Math.min(1, (2 * atMost) / factorial(n));
}

/** The sizes of the groups of equal values that hold more than one. */
function tieGroups(values: readonly number[]): number[] {
  const sizes = values.reduce((counts, value) => counts.set(value, (counts.get(value) ?? 0) + 1), new Map<number, number>());
  return [...sizes.values()].filter((size) => size > 1);
}

const sumOver = (groups: readonly number[], term: (size: number) => number): number => groups.reduce((sum, size) => sum + term(size), 0);

/** One side's tie terms in the variance of S: tied pairs, Σ t(t−1)(t−2) and Σ t(t−1)(2t+5). */
const tieTerms = (groups: readonly number[]): { pairs: number; third: number; spread: number } => ({
  pairs: sumOver(groups, (t) => (t * (t - 1)) / 2),
  third: sumOver(groups, (t) => t * (t - 1) * (t - 2)),
  spread: sumOver(groups, (t) => t * (t - 1) * (2 * t + 5)),
});

/** The variance of Kendall's S under no association, corrected for ties in either side. */
function kendallVariance(n: number, yGroups: readonly number[], xGroups: readonly number[]): number {
  const m = n * (n - 1);
  const [y, x] = [tieTerms(yGroups), tieTerms(xGroups)];
  return (m * (2 * n + 5) - y.spread - x.spread) / 18 + (2 * y.pairs * x.pairs) / m + (y.third * x.third) / (9 * m * (n - 2));
}

/** Kendall's p: exact for untied samples up to KENDALL_EXACT_SIZE points (or with at most one pair
 *  out of order), otherwise from the normal approximation of S with the tie-corrected variance. */
function kendallProbability(pairs: NumericPairs): Result {
  const tau = kendall(pairs);
  if (isSpreadsheetErrorValue(tau)) return tau;
  const n = pairs.ys.length;
  const [yGroups, xGroups] = [tieGroups(pairs.ys), tieGroups(pairs.xs)];
  const { concordance } = kendallTotals(pairs);
  const allPairs = (n * (n - 1)) / 2;
  const fewer = (allPairs - Math.abs(concordance)) / 2;
  if (yGroups.length === 0 && xGroups.length === 0 && (n <= KENDALL_EXACT_SIZE || fewer <= 1)) return kendallExactTail(n, fewer);
  return Math.min(1, 2 * normalUpperTail(Math.abs(concordance) / Math.sqrt(kendallVariance(n, yGroups, xGroups))));
}

const PROBABILITIES: Record<CorrelationMethod, (pairs: NumericPairs) => Result> = {
  pearson: pearsonProbability,
  spearman: spearmanProbability,
  kendall: kendallProbability,
};

/** CORREL.TEST: the two-sided p value of the method's correlation. A side that never varies, or
 *  fewer than two pairs, is #DIV/0! as the coefficient is. */
export const correlationProbability = (pairs: NumericPairs, method: CorrelationMethod): Result => PROBABILITIES[method](pairs);
