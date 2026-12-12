/**
 * STL, the seasonal-trend decomposition by LOESS, as statsmodels' `tsa.seasonal.STL(...).fit()` computes it
 * (`_stl.pyx`, a port of the NETLIB Fortran): inner passes that smooth each cycle-subseries, low-pass filter the
 * seasonal and smooth the trend, and outer passes that reweight points by their residuals when robust. The LOESS
 * degree and jump are statsmodels' defaults, 1 and 1. Indices follow the Fortran's 1-based positions where the
 * original does, so each step reads as its counterpart. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import type { Read } from "./table-args";

export interface StlOptions {
  period: number;
  seasonal?: number;
  trend?: number;
  lowPass?: number;
  robust?: boolean;
  innerIter?: number;
  outerIter?: number;
}

export interface StlConfig {
  period: number;
  seasonal: number;
  trend: number;
  lowPass: number;
  innerIter: number;
  outerIter: number;
}

export interface StlParts {
  trend: number[];
  seasonal: number[];
  resid: number[];
  weights: number[];
}

/** A LOESS window over points left..right (1-based, inclusive) of a series of n points. */
interface Window {
  n: number;
  length: number;
  left: number;
  right: number;
}

const DEFAULT_SEASONAL = 7;
const TREND_SPAN = 1.5;
const LEAST_SMOOTHER = 3;
const ROBUST_ITERATIONS = { inner: 2, outer: 15 };
const PLAIN_ITERATIONS = { inner: 5, outer: 0 };
// _est's cut-offs: within h1 a point weighs 1, past h9 nothing; and the line is skipped when the spread of x is tiny.
const NEAR_SHARE = 0.001;
const FAR_SHARE = 0.999;
const FLAT_SHARE = 0.001;
// _rwts: the bisquare's scale is six times the median absolute residual, taken as 3·(two middle order statistics).
const MAD_SCALE = 3;
// _fts's last moving average is three points long.
const LAST_AVERAGE = 3;

const isOdd = (value: number): boolean => Number.isInteger(value) && value % 2 === 1;
const oddAtLeast = (value: number): number => value + (value % 2 === 0 ? 1 : 0);

/** statsmodels' default trend smoother: the smallest odd integer ≥ 1.5·period / (1 − 1.5/seasonal). */
export const defaultTrend = (period: number, seasonal: number): number => oddAtLeast(Math.ceil((TREND_SPAN * period) / (1 - TREND_SPAN / seasonal)));

/** A smoother length statsmodels accepts: odd, at least 3 and, for trend and low-pass, above the period. */
const smootherOk = (length: number, period: number | null): boolean => isOdd(length) && length >= LEAST_SMOOTHER && (period === null || length > period);

/** The options with statsmodels' defaults filled in; #NUM! for any value STL raises on. */
export function stlConfig(options: StlOptions): Read<StlConfig> {
  const { period, robust = false } = options;
  if (!Number.isInteger(period) || period < 2) return NUM_ERROR;
  const seasonal = options.seasonal ?? DEFAULT_SEASONAL;
  if (!smootherOk(seasonal, null)) return NUM_ERROR;
  const trend = options.trend ?? defaultTrend(period, seasonal);
  const lowPass = options.lowPass ?? oddAtLeast(period + 1);
  if (!smootherOk(trend, period) || !smootherOk(lowPass, period)) return NUM_ERROR;
  const iterations = robust ? ROBUST_ITERATIONS : PLAIN_ITERATIONS;
  const innerIter = options.innerIter ?? iterations.inner;
  const outerIter = options.outerIter ?? iterations.outer;
  const iterationsOk = Number.isInteger(innerIter) && innerIter >= 1 && Number.isInteger(outerIter) && outerIter >= 0;
  return iterationsOk ? { period, seasonal, trend, lowPass, innerIter, outerIter } : NUM_ERROR;
}

/** _est's tricube weight of the point at 1-based position `at` for an estimate at xs, before the robust weight. */
function tricube(at: number, xs: number, h: number): number {
  const r = Math.abs(at - xs);
  if (r > FAR_SHARE * h) return 0;
  return r <= NEAR_SHARE * h ? 1 : (1 - (r / h) ** 3) ** 3;
}

/** _est's normalised weights, tilted into a local line when the window spreads (degree 1). */
function lineWeights(normalised: number[], window: Window, xs: number, h: number): number[] {
  if (!(h > 0)) return normalised;
  const positions = normalised.map((_, index) => window.left + index);
  const centre = normalised.reduce((sum, weight, index) => sum + weight * (positions[index] ?? 0), 0);
  const spread = normalised.reduce((sum, weight, index) => sum + weight * ((positions[index] ?? 0) - centre) ** 2, 0);
  if (!(Math.sqrt(spread) > FLAT_SHARE * (window.n - 1))) return normalised;
  const slope = (xs - centre) / spread;
  return normalised.map((weight, index) => weight * (slope * ((positions[index] ?? 0) - centre) + 1));
}

/** _est: the LOESS value at xs from the window's points; NaN when every weight is 0. */
function loessAt(y: readonly number[], window: Window, xs: number, robust: readonly number[] | null): number {
  const widest = Math.max(xs - window.left, window.right - xs);
  const h = window.length > window.n ? widest + Math.floor((window.length - window.n) / 2) : widest;
  const raw = Array.from({ length: window.right - window.left + 1 }, (_, index) => {
    const at = window.left + index;
    return tricube(at, xs, h) * (robust ? (robust[at - 1] ?? 0) : 1);
  });
  const total = raw.reduce((sum, weight) => sum + weight, 0);
  if (!(total > 0)) return Number.NaN;
  const weights = lineWeights(
    raw.map((weight) => weight / total),
    window,
    xs,
    h,
  );
  return weights.reduce((sum, weight, index) => sum + weight * (y[window.left - 1 + index] ?? 0), 0);
}

/** The window _ess slides to the point at 0-based index i: fixed at the start until the middle, then one step a point. */
function slidingWindow(n: number, length: number, index: number): Window {
  if (length >= n) return { n, length, left: 1, right: n };
  const half = Math.floor((length + 2) / 2);
  const shift = Math.min(Math.max(index + 1 - half, 0), n - length);
  return { n, length, left: 1 + shift, right: length + shift };
}

/** _ess with jump 1: the LOESS of every point, the point itself where the estimate has no weight. */
export function loessSmooth(y: readonly number[], length: number, robust: readonly number[] | null): number[] {
  if (y.length < 2) return [...y];
  return y.map((value, index) => {
    const estimate = loessAt(y, slidingWindow(y.length, length, index), index + 1, robust);
    return Number.isNaN(estimate) ? value : estimate;
  });
}

/** _ma: the running mean of `length` points, kept as statsmodels' running sum so the rounding matches. */
export function movingAverage(x: readonly number[], length: number): number[] {
  const running = { sum: x.slice(0, length).reduce((sum, value) => sum + value, 0) };
  const first = running.sum / length;
  const rest = Array.from({ length: x.length - length }, (_, index) => {
    running.sum += (x[index + length] ?? 0) - (x[index] ?? 0);
    return running.sum / length;
  });
  return [first, ...rest];
}

/** One cycle-subseries smoothed and extended a point each way (_ss's work2), with its robust weights. */
function smoothedSubseries(sub: readonly number[], seasonal: number, robust: readonly number[] | null): number[] {
  const k = sub.length;
  const inner = loessSmooth(sub, seasonal, robust);
  const before = loessAt(sub, { n: k, length: seasonal, left: 1, right: Math.min(seasonal, k) }, 0, robust);
  const after = loessAt(sub, { n: k, length: seasonal, left: Math.max(1, k - seasonal + 1), right: k }, k + 1, robust);
  return [Number.isNaN(before) ? (inner[0] ?? 0) : before, ...inner, Number.isNaN(after) ? (inner[k - 1] ?? 0) : after];
}

/** _ss: each cycle-subseries of the detrended series smoothed, laid back out over n + 2·period points. */
function cycleSubseries(detrended: readonly number[], config: StlConfig, robust: readonly number[] | null): number[] {
  const { period } = config;
  const season = Array.from({ length: detrended.length + 2 * period }, () => 0);
  Array.from({ length: period }).forEach((_, j) => {
    const count = Math.floor((detrended.length - (j + 1)) / period) + 1;
    const positions = Array.from({ length: count }, (__, i) => i * period + j);
    const weights = robust ? positions.map((position) => robust[position] ?? 0) : null;
    const smoothed = smoothedSubseries(
      positions.map((position) => detrended[position] ?? 0),
      config.seasonal,
      weights,
    );
    smoothed.forEach((value, m) => {
      season[m * period + j] = value;
    });
  });
  return season;
}

/** _fts and the low-pass _ess: moving averages of period, period and 3 points, then a LOESS of length low_pass. */
function lowPassFilter(season: readonly number[], config: StlConfig): number[] {
  const averaged = movingAverage(movingAverage(movingAverage(season, config.period), config.period), LAST_AVERAGE);
  return loessSmooth(averaged, config.lowPass, null);
}

interface StlState {
  trend: number[];
  seasonal: number[];
}

/** _onestp: one inner pass, the seasonal from the detrended series and the trend from the deseasonalised one. */
function innerPass(y: readonly number[], config: StlConfig, state: StlState, robust: readonly number[] | null): StlState {
  const season = cycleSubseries(
    y.map((value, i) => value - (state.trend[i] ?? 0)),
    config,
    robust,
  );
  const low = lowPassFilter(season, config);
  const seasonal = y.map((_, i) => (season[config.period + i] ?? 0) - (low[i] ?? 0));
  const trend = loessSmooth(
    y.map((value, i) => value - (seasonal[i] ?? 0)),
    config.trend,
    robust,
  );
  return { trend, seasonal };
}

/** _rwts: bisquare weights of the residuals, scaled by six times their median absolute value. */
export function robustWeights(y: readonly number[], fit: readonly number[]): number[] {
  const residuals = y.map((value, i) => Math.abs(value - (fit[i] ?? 0)));
  const sorted = residuals.toSorted((a, b) => a - b);
  const middle = Math.floor(y.length / 2);
  const scale = MAD_SCALE * ((sorted[middle] ?? 0) + (sorted[y.length - middle - 1] ?? 0));
  if (scale === 0) return residuals.map(() => 1);
  return residuals.map((r) => (r <= NEAR_SHARE * scale ? 1 : r <= FAR_SHARE * scale ? (1 - (r / scale) ** 2) ** 2 : 0));
}

/** One outer pass: `innerIter` inner passes, with the robust weights of the pass before (none at first). */
function outerPass(y: readonly number[], config: StlConfig, state: StlState, robust: readonly number[] | null): StlState {
  return Array.from({ length: config.innerIter }).reduce<StlState>((current) => innerPass(y, config, current, robust), state);
}

/** `fit`: the decomposition after 1 + outerIter outer passes, each later one reweighted by the last fit's residuals. */
export function stlDecompose(y: readonly number[], config: StlConfig): StlParts {
  const start = { state: outerPass(y, config, { trend: y.map(() => 0), seasonal: y.map(() => 0) }, null), weights: y.map(() => 1) };
  const done = Array.from({ length: config.outerIter }).reduce<typeof start>((previous) => {
    const fit = y.map((_, i) => (previous.state.trend[i] ?? 0) + (previous.state.seasonal[i] ?? 0));
    const weights = robustWeights(y, fit);
    return { state: outerPass(y, config, previous.state, weights), weights };
  }, start);
  const { trend, seasonal } = done.state;
  return { trend, seasonal, resid: y.map((value, i) => value - (seasonal[i] ?? 0) - (trend[i] ?? 0)), weights: done.weights };
}

/** STL of a series at least two periods long (an engine rule; statsmodels has none); #NUM! otherwise. */
export function stlOf(y: readonly number[], options: StlOptions): Read<StlParts> {
  const config = stlConfig(options);
  if (isSpreadsheetErrorValue(config)) return config;
  return y.length >= 2 * config.period ? stlDecompose(y, config) : NUM_ERROR;
}

/** A header of `names`, then a row per point with each column's value: statsmodels' frame of the parts. */
export function columnsTable(names: readonly string[], columns: readonly (readonly number[])[]): (string | number)[][] {
  const points = columns[0]?.length ?? 0;
  return [[...names], ...Array.from({ length: points }, (_, i) => columns.map((column) => column[i] ?? 0))];
}

/** STL's spill: trend, seasonal, resid and weights per point. */
export const stlTable = (parts: StlParts): (string | number)[][] =>
  columnsTable(["trend", "seasonal", "resid", "weights"], [parts.trend, parts.seasonal, parts.resid, parts.weights]);
