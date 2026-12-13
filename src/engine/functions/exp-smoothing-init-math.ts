/**
 * The initial level, trend and seasonal states statsmodels' exponential smoothing models start from
 * (`_initialization_simple` and `_initialization_heuristic`), which ETSModel and the Holt-Winters
 * ExponentialSmoothing share: the simple rules below 10 + 2·(m//2) points, the heuristic from there. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import { intercept, slope } from "./analysis-math";
import { sampleMean } from "./sampleMean";
import type { Read } from "./table-args";
import { centredAverage } from "./time-series-math";

export type Component = "add" | "mul";

export interface InitialStates {
  level: number;
  /** 0 without a trend. */
  trend: number;
  /** The first period's seasonal factors in time order; empty without a season. */
  seasonal: number[];
}

/** The components the states are for: the trend and season absent (null) or additive or multiplicative. */
export interface StateShape {
  trend: Component | null;
  seasonal: Component | null;
  period: number;
}

// The heuristic fits its line to this many points, needs at least as many, and averages at most this many cycles.
const LINE_POINTS = 10;
const MAX_CYCLES = 5;

/** The fewest points the heuristic accepts: 10, plus the trend's window lost at both ends for a seasonal model. */
const heuristicPoints = (shape: StateShape): number => LINE_POINTS + (shape.seasonal ? 2 * Math.floor(shape.period / 2) : 0);

const removed = (value: number, part: number, kind: Component): number => (kind === "add" ? value - part : value / part);

/** The seasonal factors made to sum to 0 (additive) or average 1 (multiplicative). */
function normalised(factors: number[], kind: Component): number[] {
  const center = sampleMean(factors);
  return factors.map((factor) => removed(factor, center, kind));
}

/** The level and trend of a line through the first ten points against 1…10; a multiplicative trend is 1 + slope/level. */
function lineStates(values: readonly number[], trend: Component | null): Read<{ level: number; trend: number }> {
  const ys = values.slice(0, LINE_POINTS);
  const pairs = { ys, xs: ys.map((_, index) => index + 1) };
  const [level, rise] = [intercept(pairs), slope(pairs)];
  if (typeof level !== "number" || typeof rise !== "number") return NUM_ERROR;
  if (trend === null) return { level, trend: 0 };
  return { level, trend: trend === "add" ? rise : 1 + rise / level };
}

/** `_initialization_simple`: without a season the first point (and the first step); with one, the first period's mean. */
function simpleStates(values: readonly number[], shape: StateShape): Read<InitialStates> {
  const [first = 0, second = 0] = values;
  if (shape.seasonal === null) {
    if (shape.trend !== null && values.length < 2) return NUM_ERROR;
    const trend = shape.trend === null ? 0 : shape.trend === "add" ? second - first : second / first;
    return { level: first, trend, seasonal: [] };
  }
  const m = shape.period;
  if (values.length < 2 * m) return NUM_ERROR;
  const level = sampleMean(values.slice(0, m));
  const steps = values.slice(m, 2 * m).map((value, index) => (value - (values[index] ?? 0)) / m);
  const trend = shape.trend === null ? 0 : sampleMean(steps);
  return { level, trend, seasonal: values.slice(0, m).map((value) => removed(value, level, shape.seasonal ?? "add")) };
}

/** The heuristic's seasonal factors over up to five cycles, and the centred trend it leaves for the line. */
function heuristicSeason(values: readonly number[], shape: StateShape, kind: Component): { seasonal: number[]; trend: number[] } {
  const m = shape.period;
  const cycles = Math.max(Math.min(MAX_CYCLES, Math.floor(values.length / m)), Math.ceil(heuristicPoints(shape) / m));
  const series = values.slice(0, m * cycles);
  const centred = centredAverage(series, m);
  const detrended = series.map((value, index) => {
    const level = centred[index];
    return level === null || level === undefined ? null : removed(value, level, kind);
  });
  const phases = Array.from({ length: m }, (_, phase) => detrended.filter((value, index): value is number => value !== null && index % m === phase));
  return { seasonal: normalised(phases.map(sampleMean), kind), trend: centred.filter((value): value is number => value !== null) };
}

/** `_initialization_heuristic`: the seasonal factors from the detrended cycles, then the line through the trend (or the series). */
function heuristicStates(values: readonly number[], shape: StateShape): Read<InitialStates> {
  if (values.length < heuristicPoints(shape) || (shape.seasonal && values.length < 2 * shape.period)) return NUM_ERROR;
  const season = shape.seasonal ? heuristicSeason(values, shape, shape.seasonal) : { seasonal: [], trend: [...values] };
  const line = lineStates(season.trend, shape.trend);
  return isSpreadsheetErrorValue(line) ? line : { ...line, seasonal: season.seasonal };
}

/** The states an estimated fit starts from: the simple rules below 10 + 2·(m//2) points, the heuristic from there. */
export function initialStates(values: readonly number[], shape: StateShape): Read<InitialStates> {
  return values.length < heuristicPoints(shape) ? simpleStates(values, shape) : heuristicStates(values, shape);
}
