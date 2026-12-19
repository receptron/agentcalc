/**
 * The rules of the risk metrics, each a pandas / numpy / scipy formula over a price or return series:
 * drawdown and growth over prices, volatility, Sharpe and Sortino ratios, value at risk, expected
 * shortfall and market beta over returns. The spreadsheet arguments are read in risk-metrics.ts.
 */

import { correctedSumOfProducts, deviationsFromMean } from "./centredDeviations";
import { normalQuantile } from "./distribution-math";
import { locationPlusScaled } from "./location-scale-math";
import { normalShortfall } from "./normal-shortfall-math";
import { quantile } from "./quantile-math";
import { sampleMean } from "./sampleMean";
import { sampleStdev, sampleVariance } from "./statistical-math";
import { equivalentRate } from "../moreFinancialMath";
import { DIV_ZERO_ERROR, finiteOrNum, NA_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";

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
export const volatility = (returns: readonly number[], periodsPerYear: number): Answer => annualised(sampleStdev([...returns]), periodsPerYear);

const excess = (returns: readonly number[], level: number): number[] => returns.map((value) => value - level);

/** `mean(r - rf) / std(r - rf, ddof=1) * sqrt(periods)`; periods at or below 0 #NUM! before no spread #DIV/0!. */
export function sharpeRatio(returns: readonly number[], riskFree: number, periodsPerYear: number): Answer {
  if (periodsPerYear <= 0) return NUM_ERROR;
  const over = excess(returns, riskFree);
  const spread = sampleStdev(over);
  if (typeof spread !== "number") return spread;
  return spread === 0 ? DIV_ZERO_ERROR : annualised(sampleMean(over) / spread, periodsPerYear);
}

/** `mean(r - t) / sqrt(mean(min(r - t, 0)²)) * sqrt(periods)`; no return below the target is #DIV/0!. */
export function sortinoRatio(returns: readonly number[], target: number, periodsPerYear: number): Answer {
  if (periodsPerYear <= 0) return NUM_ERROR;
  const over = excess(returns, target);
  const shortfall = over.reduce((sum, value) => sum + Math.min(value, 0) ** 2, 0) / over.length;
  return shortfall === 0 ? DIV_ZERO_ERROR : annualised(sampleMean(over) / Math.sqrt(shortfall), periodsPerYear);
}

const isConfidence = (confidence: number): boolean => confidence > 0 && confidence < 1;

/** `np.quantile(r, 1 - confidence, method="linear")`: a loss is a negative return. */
export const historicalVar = (returns: readonly number[], confidence: number): Answer =>
  isConfidence(confidence) ? quantile(returns, 1 - confidence, "linear") : NUM_ERROR;

/** The normal fit's mean and sample standard deviation, and its z at 1 − confidence. */
function normalFit(returns: readonly number[], confidence: number): { mean: number; spread: number; tail: number } | SpreadsheetError {
  if (!isConfidence(confidence)) return NUM_ERROR;
  const spread = sampleStdev([...returns]);
  if (typeof spread !== "number") return spread;
  if (spread === 0) return DIV_ZERO_ERROR;
  return { mean: sampleMean(returns), spread, tail: 1 - confidence };
}

/** mean + spread · z; a fit whose mean or spread overflowed keeps the plain sum, as its rounding is not this rule's. */
function fittedQuantile(mean: number, spread: number, tail: number): number {
  const z = normalQuantile(tail);
  return Number.isFinite(mean) && Number.isFinite(spread) ? locationPlusScaled(mean, spread, z) : mean + spread * z;
}

/** `norm.ppf(1 - confidence, r.mean(), r.std(ddof=1))`. */
export function parametricVar(returns: readonly number[], confidence: number): Answer {
  const fit = normalFit(returns, confidence);
  return "mean" in fit ? fittedQuantile(fit.mean, fit.spread, fit.tail) : fit;
}

/** Historical: the mean of the returns at or below the historical VaR; parametric: the normal fit's
 *  mean below its quantile, `μ − σ φ(Φ⁻¹(α)) / α`. */
export function conditionalVar(returns: readonly number[], confidence: number, method: CvarMethod): Answer {
  if (method === "parametric") {
    const fit = normalFit(returns, confidence);
    return "mean" in fit ? normalShortfall(fit.mean, fit.spread, fit.tail) : fit;
  }
  const threshold = historicalVar(returns, confidence);
  if (typeof threshold !== "number") return threshold;
  return sampleMean(returns.filter((value) => value <= threshold));
}

/** `cov(r, b, ddof=1) / var(b, ddof=1)`; series of different lengths #N/A, a benchmark without spread #DIV/0!. */
export function marketBeta(returns: readonly number[], benchmark: readonly number[]): Answer {
  if (returns.length !== benchmark.length) return NA_ERROR;
  const variance = sampleVariance([...benchmark]);
  if (typeof variance !== "number") return variance;
  if (variance === 0) return DIV_ZERO_ERROR;
  const covariance = correctedSumOfProducts(deviationsFromMean(returns), deviationsFromMean(benchmark)) / (returns.length - 1);
  return finiteOrNum(covariance / variance);
}
