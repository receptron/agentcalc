/**
 * The rules of the risk metrics, each a pandas / numpy / scipy formula over a price or return series:
 * drawdown and growth over prices, volatility, Sharpe and Sortino ratios, value at risk, expected
 * shortfall and market beta over returns. The spreadsheet arguments are read in risk-metrics.ts.
 */

import { correctedSumOfProducts, deviationsFromMean } from "./centredDeviations";
import { scaledDownsideDeviation } from "./downside-deviation-math";
import { normalDensity, normalQuantile } from "./distribution-math";
import { locationPlusScaled, locationPlusScaledNumber } from "./location-scale-math";
import { normalShortfall } from "./normal-shortfall-math";
import { overflowFreeMean } from "./overflow-free-mean-math";
import { quantile } from "./quantile-math";
import { mayRescue } from "./ratio-rescue-math";
import { annualisedScaledRatio } from "./scaled-ratio-math";
import { sampleMean } from "./sampleMean";
import { riskSampleStdev, scaledSampleStdev } from "./scaled-spread-math";
import { scaleExponent } from "./equilibration";
import { plainSquaredDeviations, plainSumHolds, shiftedDown } from "./scaledSpread";
import type { ScaledNumber } from "./scaledNumber";
import { equivalentRate } from "../moreFinancialMath";
import { DIV_ZERO_ERROR, finiteOrNum, isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";

type Answer = number | SpreadsheetError;

export const CVAR_METHODS = ["historical", "parametric"] as const;
export type CvarMethod = (typeof CVAR_METHODS)[number];

const MIN_SAMPLE = 2;

const hasNonPositive = (prices: readonly number[]): boolean => prices.some((price) => price <= 0);

/** `(x / x.cummax() - 1).min()`: the deepest fall from a running peak, as a fraction (never above 0). */
export function maxDrawdown(prices: readonly number[]): Answer {
  if (hasNonPositive(prices)) return NUM_ERROR;
  const deepest = prices.reduce(
    (state, price) => {
      const peak = Math.max(state.peak, price);
      return { peak, fall: Math.min(state.fall, price / peak - 1) };
    },
    { peak: 0, fall: 0 },
  );
  return deepest.fall;
}

/** `(x[-1] / x[0]) ** (periods / (n - 1)) - 1`: the yearly rate that grows the first price to the last. */
export function compoundGrowth(prices: readonly number[], periodsPerYear: number): Answer {
  if (hasNonPositive(prices) || periodsPerYear <= 0) return NUM_ERROR;
  if (prices.length < MIN_SAMPLE) return DIV_ZERO_ERROR;
  const rate = equivalentRate((prices.length - 1) / periodsPerYear, prices[0] ?? 0, prices.at(-1) ?? 0);
  return typeof rate === "number" ? finiteOrNum(rate) : rate;
}

const annualised = (value: Answer, periodsPerYear: number): Answer =>
  periodsPerYear <= 0 ? NUM_ERROR : typeof value === "number" ? finiteOrNum(value * Math.sqrt(periodsPerYear)) : value;

/** `r.std(ddof=1) * sqrt(periods)`. */
export const volatility = (returns: readonly number[], periodsPerYear: number): Answer => annualised(riskSampleStdev(returns), periodsPerYear);

const excess = (returns: readonly number[], level: number): number[] => returns.map((value) => value - level);

/** mean / spread · √periods for rescuable inputs: main's plain division wherever its mean and spread are doubles,
 *  else worked with the powers of two apart, as the ratio can be a double. */
function annualisedRatio(over: readonly number[], spread: ScaledNumber, periodsPerYear: number): Answer {
  const plainMean = sampleMean(over);
  if (spread.exponent === 0 && Number.isFinite(plainMean)) return annualised(plainMean / spread.mantissa, periodsPerYear);
  return finiteOrNum(annualisedScaledRatio(over, spread, periodsPerYear));
}

/** Main's SHARPE, unchanged, for every input the rescue does not take. */
function plainSharpe(over: readonly number[], periodsPerYear: number): Answer {
  if (periodsPerYear <= 0) return NUM_ERROR;
  const spread = riskSampleStdev(over);
  if (typeof spread !== "number") return spread;
  return spread === 0 ? DIV_ZERO_ERROR : annualised(sampleMean(over) / spread, periodsPerYear);
}

/** Main's SORTINO, unchanged, for every input the rescue does not take. */
function plainSortino(over: readonly number[], periodsPerYear: number): Answer {
  if (periodsPerYear <= 0) return NUM_ERROR;
  const shortfall = over.reduce((sum, value) => sum + Math.min(value, 0) ** 2, 0) / over.length;
  return shortfall === 0 ? DIV_ZERO_ERROR : annualised(sampleMean(over) / Math.sqrt(shortfall), periodsPerYear);
}

function rescuedSharpe(over: readonly number[], periodsPerYear: number): Answer {
  const spread = scaledSampleStdev(over);
  if (isSpreadsheetErrorValue(spread)) return spread;
  return spread.mantissa === 0 ? DIV_ZERO_ERROR : annualisedRatio(over, spread, periodsPerYear);
}

function rescuedSortino(over: readonly number[], periodsPerYear: number): Answer {
  const downside = scaledDownsideDeviation(over);
  return downside.mantissa === 0 ? DIV_ZERO_ERROR : annualisedRatio(over, downside, periodsPerYear);
}

/** `mean(r - rf) / std(r - rf, ddof=1) * sqrt(periods)`; periods at or below 0 #NUM! before no spread #DIV/0!. */
export function sharpeRatio(returns: readonly number[], riskFree: number, periodsPerYear: number): Answer {
  const over = excess(returns, riskFree);
  const rescue = mayRescue({ excess: over, level: riskFree, periodsPerYear });
  return rescue ? rescuedSharpe(over, periodsPerYear) : plainSharpe(over, periodsPerYear);
}

/** `mean(r - t) / sqrt(mean(min(r - t, 0)²)) * sqrt(periods)`; no return below the target is #DIV/0!. */
export function sortinoRatio(returns: readonly number[], target: number, periodsPerYear: number): Answer {
  const over = excess(returns, target);
  const rescue = mayRescue({ excess: over, level: target, periodsPerYear });
  return rescue ? rescuedSortino(over, periodsPerYear) : plainSortino(over, periodsPerYear);
}

const isConfidence = (confidence: number): boolean => confidence > 0 && confidence < 1;

/** `np.quantile(r, 1 - confidence, method="linear")`: a loss is a negative return. */
export const historicalVar = (returns: readonly number[], confidence: number): Answer =>
  isConfidence(confidence) ? quantile(returns, 1 - confidence, "linear") : NUM_ERROR;

interface NormalFit {
  mean: number;
  spread: ScaledNumber;
  tail: number;
}

/** The normal fit's mean and sample standard deviation, and its z at 1 − confidence. */
function normalFit(returns: readonly number[], confidence: number): NormalFit | SpreadsheetError {
  if (!isConfidence(confidence)) return NUM_ERROR;
  const spread = scaledSampleStdev(returns);
  if (isSpreadsheetErrorValue(spread)) return spread;
  if (spread.mantissa === 0) return DIV_ZERO_ERROR;
  return { mean: overflowFreeMean(returns), spread, tail: 1 - confidence };
}

/** mean + spread · z; a fit over a non-finite return keeps the plain sum, as its rounding is not this rule's. */
function fittedQuantile({ mean, spread, tail }: NormalFit): number {
  const z = normalQuantile(tail);
  if (spread.exponent !== 0) return locationPlusScaledNumber(mean, spread, z);
  const plain = spread.mantissa;
  return Number.isFinite(mean) && Number.isFinite(plain) ? locationPlusScaled(mean, plain, z) : mean + plain * z;
}

/** The fit's mean below its quantile; a shifted spread takes φ(z) / α rounded once, as that spread cannot be a finite double. */
function fittedShortfall({ mean, spread, tail }: NormalFit): number {
  if (spread.exponent === 0) return normalShortfall(mean, spread.mantissa, tail);
  return locationPlusScaledNumber(mean, spread, -(normalDensity(normalQuantile(tail)) / tail));
}

/** `norm.ppf(1 - confidence, r.mean(), r.std(ddof=1))`. */
export function parametricVar(returns: readonly number[], confidence: number): Answer {
  const fit = normalFit(returns, confidence);
  return "mean" in fit ? fittedQuantile(fit) : fit;
}

/** Historical: the mean of the returns at or below the historical VaR; parametric: the normal fit's
 *  mean below its quantile, `μ − σ φ(Φ⁻¹(α)) / α`. */
export function conditionalVar(returns: readonly number[], confidence: number, method: CvarMethod): Answer {
  if (method === "parametric") {
    const fit = normalFit(returns, confidence);
    return "mean" in fit ? fittedShortfall(fit) : fit;
  }
  const threshold = historicalVar(returns, confidence);
  if (typeof threshold !== "number") return threshold;
  return sampleMean(returns.filter((value) => value <= threshold));
}

interface BetaMoments {
  benchmarkSquares: number;
  products: number;
  holds: boolean;
}

/** The benchmark's Σ(b − b̄)² and the series' corrected Σ(r − r̄)(b − b̄), held where both series' plain squares are. */
function betaMoments(returns: readonly number[], benchmark: readonly number[]): BetaMoments {
  const benchmarkSquares = plainSquaredDeviations(benchmark);
  const products = correctedSumOfProducts(deviationsFromMean(returns), deviationsFromMean(benchmark));
  const holds = plainSumHolds(benchmarkSquares, benchmark.length) && plainSumHolds(plainSquaredDeviations(returns), returns.length);
  return { benchmarkSquares, products, holds };
}

/** The moments over both series shifted by one power of two, so the ratio keeps the digits the two moments share. */
function shiftedBetaMoments(returns: readonly number[], benchmark: readonly number[]): BetaMoments {
  const shift = scaleExponent([...returns, ...benchmark]);
  return betaMoments(shiftedDown(returns, shift), shiftedDown(benchmark, shift));
}

/** `cov(r, b, ddof=1) / var(b, ddof=1)`; series of different lengths #N/A, a benchmark without spread #DIV/0!. */
export function marketBeta(returns: readonly number[], benchmark: readonly number[]): Answer {
  if (returns.length !== benchmark.length) return NA_ERROR;
  if (benchmark.length < MIN_SAMPLE) return DIV_ZERO_ERROR;
  const plain = betaMoments(returns, benchmark);
  const valuesFinite = returns.every(Number.isFinite) && benchmark.every(Number.isFinite);
  const { benchmarkSquares, products } = plain.holds || !valuesFinite ? plain : shiftedBetaMoments(returns, benchmark);
  const variance = benchmarkSquares / (benchmark.length - 1);
  if (variance === 0) return DIV_ZERO_ERROR;
  return finiteOrNum(products / (returns.length - 1) / variance);
}
