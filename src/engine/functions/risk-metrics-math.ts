/**
 * The rules of the risk metrics, each a pandas / numpy / scipy formula over a price or return series:
 * drawdown and growth over prices, volatility, Sharpe and Sortino ratios, value at risk, expected
 * shortfall and market beta over returns. The spreadsheet arguments are read in risk-metrics.ts.
 */

import { correctedSumOfProducts, deviationsFromMean } from "./centredDeviations";
import { sumOfProducts } from "./exact-residual-math";
import { locationPlusScaled, locationPlusScaledNumber } from "./location-scale-math";
import { lossTail, type LossTail } from "./loss-tail-math";
import { normalShortfall, shortfallFactor } from "./normal-shortfall-math";
import { overflowFreeMean } from "./overflow-free-mean-math";
import { quantile } from "./quantile-math";
import { mayRescue } from "./ratio-rescue-math";
import { annualisedScaledRatio } from "./scaled-ratio-math";
import { sampleMean } from "./sampleMean";
import { downsideSquares, sortinoFromSquares } from "./sortino-ratio-math";
import { scaledSampleStdev } from "./scaled-spread-math";
import { exactBeta, exactSampleStdev, exactSharpe, exactVolatility, needsExactWork, staysUnderPlainTop } from "./exact-sample-statistics-math";
import { exactMean } from "./exactMoments";
import { timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";
import { sampleStdev, sampleVariance } from "./statistical-math";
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

/** Whether a sample is worked exactly: two or more values, one past the plain scale, all finite. */
const worksExactly = (values: readonly number[]): boolean => values.length >= MIN_SAMPLE && needsExactWork(values);

/** An exact answer, #DIV/0! where it had no spread to divide by. */
const finiteOrNoSpread = (value: number | null): Answer => (value === null ? DIV_ZERO_ERROR : finiteOrNum(value));

const isPeriods = (periodsPerYear: number): boolean => Number.isFinite(periodsPerYear) && periodsPerYear > 0;

/** `r.std(ddof=1) * sqrt(periods)`. */
export const volatility = (returns: readonly number[], periodsPerYear: number): Answer =>
  worksExactly(returns) && isPeriods(periodsPerYear)
    ? finiteOrNum(exactVolatility(returns, periodsPerYear))
    : annualised(sampleStdev([...returns]), periodsPerYear);

const excess = (returns: readonly number[], level: number): number[] => returns.map((value) => value - level);

/** mean / spread · √periods for rescuable inputs: main's plain division wherever its mean and spread are doubles,
 *  else worked with the powers of two apart, as the ratio can be a double. */
function annualisedRatio(over: readonly number[], spread: ScaledNumber, periodsPerYear: number): Answer {
  const plainMean = sampleMean(over);
  if (spread.exponent === 0 && Number.isFinite(plainMean)) return annualised(plainMean / spread.mantissa, periodsPerYear);
  return finiteOrNum(annualisedScaledRatio(over, spread, periodsPerYear));
}

/** Preserves main's SHARPE results and error precedence for every input the rescue does not take. */
function plainSharpe(over: readonly number[], periodsPerYear: number): Answer {
  if (periodsPerYear <= 0) return NUM_ERROR;
  const spread = sampleStdev([...over]);
  if (typeof spread !== "number") return spread;
  return spread === 0 ? DIV_ZERO_ERROR : annualised(sampleMean(over) / spread, periodsPerYear);
}

/** Main's SORTINO arithmetic for every input the rescue does not take: there it answers only errors, so it
 *  preserves main's results and error precedence. */
function plainSortino(over: readonly number[], periodsPerYear: number): Answer {
  if (periodsPerYear <= 0) return NUM_ERROR;
  const shortfall = over.reduce((sum, value) => sum + Math.min(value, 0) ** 2, 0) / over.length;
  return shortfall === 0 ? DIV_ZERO_ERROR : annualised(sampleMean(over) / Math.sqrt(shortfall), periodsPerYear);
}

// The returns as written decide the exact path, so an in-band sample keeps main's answer whatever its excess.
function rescuedSharpe(returns: readonly number[], over: readonly number[], periodsPerYear: number): Answer {
  if (worksExactly(returns)) return finiteOrNoSpread(exactSharpe(over, periodsPerYear));
  const spread = scaledSampleStdev(over);
  if (isSpreadsheetErrorValue(spread)) return spread;
  return spread.mantissa === 0 ? DIV_ZERO_ERROR : annualisedRatio(over, spread, periodsPerYear);
}

// No returns is main's 0 / 0, #NUM!; no return below the target, #DIV/0!.
function rescuedSortino(over: readonly number[], periodsPerYear: number): Answer {
  if (over.length === 0) return NUM_ERROR;
  const squares = downsideSquares(over);
  return squares === 0n ? DIV_ZERO_ERROR : finiteOrNum(sortinoFromSquares(over, squares, periodsPerYear));
}

/** `mean(r - rf) / std(r - rf, ddof=1) * sqrt(periods)`; periods at or below 0 #NUM! before no spread #DIV/0!. */
export function sharpeRatio(returns: readonly number[], riskFree: number, periodsPerYear: number): Answer {
  const over = excess(returns, riskFree);
  const rescue = mayRescue({ excess: over, level: riskFree, periodsPerYear });
  return rescue ? rescuedSharpe(returns, over, periodsPerYear) : plainSharpe(over, periodsPerYear);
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
  loss: LossTail;
}

/** The normal fit's mean and sample standard deviation, and its z at 1 − confidence. */
function normalFit(returns: readonly number[], confidence: number): NormalFit | SpreadsheetError {
  if (!isConfidence(confidence)) return NUM_ERROR;
  const exactly = worksExactly(returns);
  // Past the top main's spread shifted by a power of two holds, and the fit's rounding there is pinned to it.
  const spread = exactly && staysUnderPlainTop(returns) ? exactSampleStdev(returns) : scaledSampleStdev(returns);
  if (isSpreadsheetErrorValue(spread)) return spread;
  if (spread.mantissa === 0) return DIV_ZERO_ERROR;
  return { mean: exactly ? exactMean(returns) : overflowFreeMean(returns), spread, loss: lossTail(confidence) };
}

/** mean + spread · z; a fit over a non-finite return keeps the plain sum, as its rounding is not this rule's. */
function fittedQuantile({ mean, spread, loss: { z } }: NormalFit): number {
  if (spread.exponent !== 0) return locationPlusScaledNumber(mean, spread, z);
  const plain = spread.mantissa;
  return Number.isFinite(mean) && Number.isFinite(plain) ? locationPlusScaled(mean, plain, z) : mean + plain * z;
}

/** The fit's mean below its quantile; a shifted spread takes φ(z) / α rounded once, as that spread cannot be a finite double. */
function fittedShortfall({ mean, spread, loss }: NormalFit): number {
  if (spread.exponent === 0) return normalShortfall(mean, spread.mantissa, loss);
  const factor = shortfallFactor(loss);
  if (factor.exponent === 0) return locationPlusScaledNumber(mean, spread, factor.mantissa);
  return sumOfProducts(mean, [timesPowerOfTwo(spread.mantissa, spread.exponent + factor.exponent)], [factor.mantissa]);
}

/** `norm.ppf(1 - confidence, r.mean(), r.std(ddof=1))`, below ½ through the exact tail as `-norm.ppf(confidence)`. */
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

/** `cov(r, b, ddof=1) / var(b, ddof=1)`; series of different lengths #N/A, a benchmark without spread #DIV/0!. */
export function marketBeta(returns: readonly number[], benchmark: readonly number[]): Answer {
  if (returns.length !== benchmark.length) return NA_ERROR;
  if (worksExactly([...returns, ...benchmark]) && benchmark.length >= MIN_SAMPLE) return finiteOrNoSpread(exactBeta(returns, benchmark));
  const variance = sampleVariance([...benchmark]);
  if (typeof variance !== "number") return variance;
  if (variance === 0) return DIV_ZERO_ERROR;
  const covariance = correctedSumOfProducts(deviationsFromMean(returns), deviationsFromMean(benchmark)) / (returns.length - 1);
  return finiteOrNum(covariance / variance);
}
