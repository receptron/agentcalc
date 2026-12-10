/**
 * The statistic and p value of the Friedman test of related samples, the p values and of two normality checks beside
 * SHAPIRO.TEST, as scipy.stats answers them: `friedmanchisquare`, `jarque_bera`, and `anderson` with
 * `method="interpolate"` (the p value read off Stephens' table of critical values). Skewness,
 * kurtosis and the Anderson-Darling statistic do not change when the data is multiplied by a
 * constant, so data far from 1 is first brought near it by a power of two (pairScale.ts), which is
 * exact.
 */

import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { chiSquareUpper } from "./distribution-families-math";
import { normalCdf, normalUpperTail } from "./distribution-math";
import { midRanks, tieTerm } from "./hypothesis-tests-math";
import { scaleExponent, scaledBy } from "./pairScale";
import { sampleMean } from "./sampleMean";
import type { TestOutcome } from "./testResult";

type Result = number | SpreadsheetError;

const MIN_TREATMENTS = 3;
const FRIEDMAN_SCALE = 12;
const SKEW_WEIGHT = 6;
const KURTOSIS_WEIGHT = 4;
const NORMAL_KURTOSIS = 3;
const JARQUE_BERA_DEGREES = 2;
const CRITICAL_DIGITS = 1000;

const nearOne = (values: readonly number[]): number[] => scaledBy(values, scaleExponent(values));
const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

// ---------------------------------------------------------------- Friedman

/** FRIEDMAN.TEST over blocks, each one value per treatment: the values ranked within each block (ties
 *  sharing their mean rank), Friedman's chi-square with the tie correction on k − 1 degrees of
 *  freedom. Fewer than three treatments, no block, or every block tied throughout: #DIV/0!. */
export function friedman(blocks: readonly number[][]): TestOutcome {
  const [n, k] = [blocks.length, blocks[0]?.length ?? 0];
  if (n === 0 || k < MIN_TREATMENTS) return DIV_ZERO_ERROR;
  const ranked = blocks.map(midRanks);
  const correction = 1 - sum(ranked.map(({ tieSizes }) => tieTerm(tieSizes))) / (k * (k * k - 1) * n);
  if (correction === 0) return DIV_ZERO_ERROR;
  const rankSums = Array.from({ length: k }, (_, treatment) => sum(ranked.map(({ ranks }) => ranks[treatment] ?? 0)));
  const squares = sum(rankSums.map((rankSum) => rankSum * rankSum));
  const statistic = ((FRIEDMAN_SCALE / (k * n * (k + 1))) * squares - 3 * n * (k + 1)) / correction;
  return { statistic, pvalue: chiSquareUpper(statistic, k - 1) };
}

// ---------------------------------------------------------------- Jarque-Bera

/** Each value less the mean. */
function centred(values: readonly number[]): number[] {
  const mean = sampleMean(values);
  return values.map((value) => value - mean);
}

const moment = (deviations: readonly number[], power: number): number => sum(deviations.map((deviation) => deviation ** power)) / deviations.length;

/** JARQUEBERA.TEST: n/6·(S² + (K − 3)²/4) from the biased skewness and kurtosis, on chi-square with 2
 *  degrees of freedom. No values, or values that never vary: #DIV/0!. */
export function jarqueBera(values: readonly number[]): Result {
  if (values.length === 0) return DIV_ZERO_ERROR;
  const deviations = centred(nearOne(values));
  const variance = moment(deviations, 2);
  if (variance === 0) return DIV_ZERO_ERROR;
  const skewness = moment(deviations, 3) / variance ** 1.5;
  const excessKurtosis = moment(deviations, 4) / (variance * variance) - NORMAL_KURTOSIS;
  const statistic = (values.length / SKEW_WEIGHT) * (skewness * skewness + (excessKurtosis * excessKurtosis) / KURTOSIS_WEIGHT);
  return chiSquareUpper(statistic, JARQUE_BERA_DEGREES);
}

// ---------------------------------------------------------------- Anderson-Darling

export type AndersonDistribution = "norm" | "expon";
export const ANDERSON_DISTRIBUTIONS: readonly AndersonDistribution[] = ["norm", "expon"];

/** Stephens' asymptotic critical values at the significance levels, and how each shrinks with n. */
interface CriticalTable {
  levels: number[];
  asymptotic: number[];
  shrink: (n: number) => number;
}

const LEVELS = [0.15, 0.1, 0.05, 0.025, 0.01];
const CRITICAL_TABLES: Readonly<Record<AndersonDistribution, CriticalTable>> = {
  norm: { levels: LEVELS, asymptotic: [0.561, 0.631, 0.752, 0.873, 1.035], shrink: (n) => 1 + 0.75 / n + 2.25 / n / n },
  expon: { levels: LEVELS, asymptotic: [0.916, 1.062, 1.321, 1.591, 1.959], shrink: (n) => 1 + 0.6 / n },
};

/** x rounded to the nearest whole number, a half to the even one, as numpy's rint. */
export function roundHalfEven(x: number): number {
  const nearest = Math.round(x);
  return nearest - x === 0.5 && nearest % 2 !== 0 ? nearest - 1 : nearest;
}

/** The critical values for n values, rounded to three decimals as scipy rounds them. */
const criticalValues = (table: CriticalTable, n: number): number[] =>
  table.asymptotic.map((value) => roundHalfEven((value / table.shrink(n)) * CRITICAL_DIGITS) / CRITICAL_DIGITS);

/** numpy's interp: the straight line between the two points either side of x, the end value outside them. */
function interpolated(x: number, xs: readonly number[], ys: readonly number[]): number {
  const last = xs.length - 1;
  if (!(x > (xs[0] ?? 0))) return ys[0] ?? 0;
  if (x >= (xs[last] ?? 0)) return ys[last] ?? 0;
  const j = xs.findLastIndex((point) => point <= x);
  const [x0, x1, y0, y1] = [xs[j] ?? 0, xs[j + 1] ?? 0, ys[j] ?? 0, ys[j + 1] ?? 0];
  return ((y1 - y0) / (x1 - x0)) * (x - x0) + y0;
}

/** ln Φ(z), from the upper tail where Φ(z) is near 1 so the logarithm keeps its digits. */
const logOfCdf = (z: number): number => (z > 0 ? Math.log1p(-normalUpperTail(z)) : Math.log(normalCdf(z)));

/** The fitted distribution's log CDF and log survival at each sorted value: the normal with the mean
 *  and the sample standard deviation, or the exponential with the mean. */
function logTails(sorted: readonly number[], distribution: AndersonDistribution): { logCdf: number[]; logSf: number[] } {
  const n = sorted.length;
  const mean = sampleMean(sorted);
  if (distribution === "expon") {
    const w = sorted.map((value) => value / mean);
    return { logCdf: w.map((z) => Math.log(-Math.expm1(-z))), logSf: w.map((z) => -z) };
  }
  const sd = Math.sqrt(sum(sorted.map((value) => (value - mean) ** 2)) / (n - 1));
  const w = sorted.map((value) => (value - mean) / sd);
  return { logCdf: w.map(logOfCdf), logSf: w.map((z) => logOfCdf(-z)) };
}

/** A² = −n − Σ (2i − 1)/n · (ln F(yᵢ) + ln(1 − F(yₙ₊₁₋ᵢ))) over the sorted values. */
export function andersonStatistic(sorted: readonly number[], distribution: AndersonDistribution): number {
  const n = sorted.length;
  const { logCdf, logSf } = logTails(sorted, distribution);
  return -n - sum(logCdf.map((value, index) => ((2 * (index + 1) - 1) / n) * (value + (logSf[n - 1 - index] ?? 0))));
}

/** ANDERSON.TEST: the Anderson-Darling p value read off Stephens' critical values by straight lines,
 *  as scipy's `anderson(method="interpolate")`, so it lies between 0.01 and 0.15. For "norm", fewer
 *  than two values or values that never vary: #DIV/0!; for "expon", no values or all 0: #DIV/0!, and a
 *  value below 0: #NUM!. */
export function andersonDarling(values: readonly number[], distribution: AndersonDistribution): Result {
  const n = values.length;
  const sorted = Float64Array.from(nearOne(values)).toSorted();
  if (distribution === "expon" && sorted.some((value) => value < 0)) return NUM_ERROR;
  const flat = distribution === "norm" ? sorted[0] === sorted[n - 1] : n === 0 || sorted[n - 1] === 0;
  if (flat) return DIV_ZERO_ERROR;
  const table = CRITICAL_TABLES[distribution];
  return interpolated(andersonStatistic(Array.from(sorted), distribution), criticalValues(table, n), table.levels);
}
