/**
 * BARNARD.TEST and BOSCHLOO.TEST: exact unconditional tests of a 2×2 table whose columns are two binomial samples,
 * as scipy.stats' `barnard_exact` and `boschloo_exact`. Every table (x₁, x₂) with the same column totals is ranked
 * by a statistic (Wald's, or Fisher's one-sided p-value); the p-value is the largest, over the common success
 * probability π, of the probability of the tables ranked at least as extreme as the observed one. Pure.
 */

import { DIV_ZERO_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { boundedMinimum } from "./brent-minimize-math";
import { hypergeometricPmf } from "./distribution-families-math";
import type { FisherAlternative } from "./fisher-exact-math";
import { logGamma } from "./special-functions";
import type { TestResult } from "./testResult";

/** Past this many tables (x₁, x₂) the ranking is too much work for a cell. */
export const MAX_TABLES = 1_000_000;
// The probability is a polynomial in π: sampled at this many steps, then each peak refined.
const GRID_STEPS = 200;
// Near 0 and 1 a peak can be narrower than a step: the grid also takes π = 2⁻ᵐ and 1 − 2⁻ᵐ down to this share of 1/N.
const ENDPOINT_DEPTH = 8;
// exp of a term this far below the largest is under the smallest double's share of it.
const NEGLIGIBLE_LOG = 800;
const PEAK_TOLERANCE = 1e-12;
// scipy counts a table as extreme as the observed one when its Fisher p-value is within this share of it.
const RELATIVE_TIE = 1e-13;

interface Columns {
  first: number;
  second: number;
}

/** ln C(n, k) for k = 0 … n. */
const logCombinations = (n: number): number[] => Array.from({ length: n + 1 }, (_, k) => logGamma(n + 1) - logGamma(k + 1) - logGamma(n - k + 1));

/** Each table's statistic, [x₁][x₂]. */
type Ranking = (x1: number, x2: number) => number;

/** Wald's statistic (p̂₁ − p̂₂) / se, pooled or not, 0 where the proportions agree, as scipy forms it. */
function wald({ first, second }: Columns, pooled: boolean): Ranking {
  return (x1, x2) => {
    const [p1, p2] = [x1 / first, x2 / second];
    if (p1 === p2) return 0;
    const p = (x1 + x2) / (first + second);
    const variance = pooled ? p * (1 - p) * (1 / first + 1 / second) : (p1 * (1 - p1)) / first + (p2 * (1 - p2)) / second;
    return (p1 - p2) / Math.sqrt(variance);
  };
}

/** Running sums of `terms`, the first term first. */
function runningSums(terms: readonly number[]): number[] {
  return terms.reduce<number[]>((sums, term) => {
    sums.push((sums[sums.length - 1] ?? 0) + term);
    return sums;
  }, []);
}

/** Fisher's one-sided p-value of each table: "less" P(X₁ ≤ x₁), "greater" P(X₂ ≤ x₂), given x₁ + x₂, as scipy's
 *  hypergeom.cdf; the cumulative probabilities are summed once for each total x₁ + x₂. */
function fisherRanking({ first, second }: Columns, side: "less" | "greater"): Ranking {
  const total = first + second;
  const draws = side === "less" ? first : second;
  const lowest = (sum: number): number => Math.max(0, draws + sum - total);
  const below = Array.from({ length: total + 1 }, (_, sum) => {
    const law = { sampleSize: draws, successes: sum, population: total };
    const ks = Array.from({ length: Math.min(draws, sum) - lowest(sum) + 1 }, (_, offset) => lowest(sum) + offset);
    return runningSums(ks.map((k) => hypergeometricPmf(k, law))).map((p) => Math.min(1, p));
  });
  return (x1, x2) => below[x1 + x2]?.[(side === "less" ? x1 : x2) - lowest(x1 + x2)] ?? 1;
}

/** ln(eˣ + eʸ), −∞ standing for no term. */
function logAddExp(x: number, y: number): number {
  const [high, low] = x > y ? [x, y] : [y, x];
  return low === Number.NEGATIVE_INFINITY ? high : high + Math.log1p(Math.exp(low - high));
}

/** ln Σ over the tables `inRegion` admits of C(n₁, x₁) C(n₂, x₂), for each s = x₁ + x₂ (−∞ where none), each sum
 *  carried as one running ln so that no list is kept per s. */
function regionCoefficients({ first, second }: Columns, inRegion: (x1: number, x2: number) => boolean): number[] {
  const [logFirst, logSecond] = [logCombinations(first), logCombinations(second)];
  const sums = Array.from({ length: first + second + 1 }, () => Number.NEGATIVE_INFINITY);
  logFirst.forEach((a, x1) =>
    logSecond.forEach((b, x2) => {
      if (inRegion(x1, x2)) sums[x1 + x2] = logAddExp(sums[x1 + x2] ?? Number.NEGATIVE_INFINITY, a + b);
    }),
  );
  return sums;
}

/** The largest of `values`, −∞ for none; a reduction, since a spread of a long list passes the call's argument limit. */
const largest = (values: readonly number[]): number => values.reduce((top, value) => Math.max(top, value), Number.NEGATIVE_INFINITY);

/** The region's polynomial: for each s with a table, ln cₛ, s and ln C(N, s) (cₛ's bound: every table of s), and N. */
interface RegionPolynomial {
  logCoefficients: number[];
  successes: number[];
  logChooses: number[];
  tableTotal: number;
}

function regionPolynomial(coefficients: readonly number[]): RegionPolynomial {
  const tableTotal = coefficients.length - 1;
  const successes = coefficients.flatMap((c, s) => (c === Number.NEGATIVE_INFINITY ? [] : [s]));
  const logChoose = logCombinations(tableTotal);
  const at = (list: readonly number[]) => (s: number) => list[s] ?? Number.NEGATIVE_INFINITY;
  return { logCoefficients: successes.map(at(coefficients)), successes, logChooses: successes.map(at(logChoose)), tableTotal };
}

/** At π: each term's ln, and its bound ln C(N, s) πˢ (1 − π)^(N − s), the binomial weight, with 0⁰ = 1. */
function termsAt({ logCoefficients, successes, logChooses, tableTotal }: RegionPolynomial, pi: number) {
  const [logPi, logRest] = [Math.log(pi), Math.log1p(-pi)];
  const weight = (s: number): number => (s === 0 ? 0 : s * logPi) + (s === tableTotal ? 0 : (tableTotal - s) * logRest);
  const lowest = Number.NEGATIVE_INFINITY;
  return {
    term: (at: number): number => (logCoefficients[at] ?? lowest) + weight(successes[at] ?? 0),
    bound: (at: number): number => (logChooses[at] ?? lowest) + weight(successes[at] ?? 0),
  };
}

/** The first place whose s is at least Nπ: the binomial weight falls away from it on both sides. */
function peakPlace(successes: readonly number[], centre: number): number {
  const search = { low: 0, high: successes.length };
  while (search.low < search.high) {
    const middle = Math.floor((search.low + search.high) / 2);
    if ((successes[middle] ?? 0) < centre) search.low = middle + 1;
    else search.high = middle;
  }
  return search.low;
}

type Terms = ReturnType<typeof termsAt>;

/** Walks from `start` by `step` while the bound stays above `floor(best)`, folding each term into `fold`. */
function walk(terms: Terms, count: number, start: number, step: number, visit: (at: number) => boolean): void {
  const place = { at: start };
  while (place.at >= 0 && place.at < count && visit(place.at)) place.at += step;
}

/** ln P(region | π) = ln Σₛ cₛ πˢ (1 − π)^(N − s). Each term is at most its binomial bound, which falls away from
 *  s = Nπ: the largest term is sought outwards until no bound can pass it, and the sum keeps the terms whose bound is
 *  within NEGLIGIBLE_LOG of it (a term further down is lost to rounding). */
function logProbability(polynomial: RegionPolynomial, pi: number): number {
  const terms = termsAt(polynomial, pi);
  const count = polynomial.successes.length;
  const start = peakPlace(polynomial.successes, polynomial.tableTotal * pi);
  const largest = { value: Number.NEGATIVE_INFINITY };
  const seek = (at: number): boolean => terms.bound(at) > largest.value && ((largest.value = Math.max(largest.value, terms.term(at))), true);
  [1, -1].forEach((step) => walk(terms, count, step > 0 ? start : start - 1, step, seek));
  const top = largest.value;
  if (top === Number.NEGATIVE_INFINITY) return top;
  const total = { sum: 0 };
  const add = (at: number): boolean => terms.bound(at) >= top - NEGLIGIBLE_LOG && ((total.sum += Math.exp(terms.term(at) - top)), true);
  [1, -1].forEach((step) => walk(terms, count, step > 0 ? start : start - 1, step, add));
  return top + Math.log(total.sum);
}

/** The points π sampled: an even grid, and powers of two towards each end, finer as the tables are more. */
function samplePoints(tableTotal: number): number[] {
  const depth = Math.ceil(Math.log2(ENDPOINT_DEPTH * Math.max(1, tableTotal)));
  const powers = Array.from({ length: depth }, (_, m) => 2 ** -(m + 1));
  const even = Array.from({ length: GRID_STEPS + 1 }, (_, step) => step / GRID_STEPS);
  return [...new Set([...even, ...powers, ...powers.map((power) => 1 - power)])].toSorted((a, b) => a - b);
}

/** The largest probability over π in [0, 1]: the best of the sampled points, each peak among them refined by the
 *  bounded method between its neighbours. */
function supremum(coefficients: readonly number[]): number {
  const polynomial = regionPolynomial(coefficients);
  const at = (pi: number): number => logProbability(polynomial, pi);
  const grid = samplePoints(polynomial.tableTotal);
  const values = grid.map(at);
  const peaks = values.flatMap((value, step) => {
    const isPeak = value >= (values[step - 1] ?? Number.NEGATIVE_INFINITY) && value >= (values[step + 1] ?? Number.NEGATIVE_INFINITY);
    if (!isPeak) return [value];
    const refined = boundedMinimum((pi) => -at(pi), grid[step - 1] ?? 0, grid[step + 1] ?? 1, PEAK_TOLERANCE);
    return "value" in refined ? [value, -refined.value] : [value];
  });
  return Math.min(1, Math.exp(largest(peaks)));
}

/** The p-value of the tables `inRegion` admits: 1 when it holds the table of no success or of all successes, the
 *  only table at π = 0 or 1. */
function regionPValue(columns: Columns, inRegion: (x1: number, x2: number) => boolean): number {
  if (inRegion(0, 0) || inRegion(columns.first, columns.second)) return 1;
  return supremum(regionCoefficients(columns, inRegion));
}

/** The column totals of [[a, b], [c, d]]. */
const columnsOf = ([a = 0, b = 0, c = 0, d = 0]: readonly number[]): Columns => ({ first: a + c, second: b + d });

const tooLarge = ({ first, second }: Columns): boolean => (first + 1) * (second + 1) > MAX_TABLES;

/** BARNARD.TEST over the counts a, b, c, d: Wald's statistic at (a, b) and its exact p-value; null past the table
 *  limit, and a column of zeros within it leaves nothing to test (NaN and 1, as scipy). */
export function barnardExact(counts: readonly number[], alternative: FisherAlternative, pooled: boolean): TestResult | null {
  const columns = columnsOf(counts);
  if (tooLarge(columns)) return null;
  if (columns.first === 0 || columns.second === 0) return { statistic: Number.NaN, pvalue: 1 };
  const rank = wald(columns, pooled);
  const observed = rank(counts[0] ?? 0, counts[1] ?? 0);
  const extreme = (x1: number, x2: number): boolean => {
    const value = rank(x1, x2);
    if (alternative === "less") return value <= observed;
    return alternative === "greater" ? value >= observed : Math.abs(value) >= Math.abs(observed);
  };
  return { statistic: observed, pvalue: regionPValue(columns, extreme) };
}

/** One side of Boschloo's test: Fisher's one-sided p-value at (a, b) and its exact p-value. */
function boschlooSide(counts: readonly number[], columns: Columns, side: "less" | "greater"): TestResult {
  const rank = fisherRanking(columns, side);
  const observed = rank(counts[0] ?? 0, counts[1] ?? 0);
  return { statistic: observed, pvalue: regionPValue(columns, (x1, x2) => rank(x1, x2) <= observed * (1 + RELATIVE_TIE)) };
}

/** BOSCHLOO.TEST over the counts a, b, c, d; two-sided is twice the smaller side, at most 1, as scipy. A column of
 *  zeros is #DIV/0! (scipy's NaN). */
export function boschlooExact(counts: readonly number[], alternative: FisherAlternative): TestResult | SpreadsheetError | null {
  const columns = columnsOf(counts);
  if (tooLarge(columns)) return null;
  if (columns.first === 0 || columns.second === 0) return DIV_ZERO_ERROR;
  if (alternative !== "two-sided") return boschlooSide(counts, columns, alternative);
  const [less, greater] = [boschlooSide(counts, columns, "less"), boschlooSide(counts, columns, "greater")];
  const smaller = less.pvalue < greater.pvalue ? less : greater;
  return { statistic: smaller.statistic, pvalue: Math.min(1, 2 * smaller.pvalue) };
}
