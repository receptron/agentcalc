/**
 * FORECAST.SCORE's metrics as utilsforecast's `losses` computes them over one series: mase and rmsse scaled by
 * the in-sample seasonal naive errors of a training series, smape, wape, the pinball (quantile) loss, and an
 * interval's coverage and Winkler score. Pure.
 */

import { CALC_ERROR, DIV_ZERO_ERROR, isSpreadsheetErrorValue, NA_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { mean } from "./analysis-math";
import { scaleExponent, scaledBy } from "./pairScale";
import { timesPowerOfTwo } from "./scaledNumber";

type Read<T> = T | SpreadsheetError;

export const FORECAST_METRICS = ["mase", "rmsse", "smape", "wape", "pinball", "coverage", "winkler"] as const;
export type ForecastMetric = (typeof FORECAST_METRICS)[number];
const INTERVAL_METRICS: readonly ForecastMetric[] = ["coverage", "winkler"];
const BOUNDS = 2;
export const isIntervalMetric = (metric: ForecastMetric): boolean => INTERVAL_METRICS.includes(metric);

/** The holdout's points: the actual values, and the point forecast or, for an interval metric, the bounds. */
export interface ForecastPoints {
  actual: number[];
  forecast: number[];
  upper: number[];
}

/** What the metrics beyond the points read: the training series (null for a missing point), the season, and
 *  pinball's quantile or the interval's level. */
export interface ForecastOptions {
  train: (number | null)[];
  season: number;
  q: number;
}

const firstError = (cells: readonly CellValue[]): SpreadsheetError | undefined => cells.find((cell) => isSpreadsheetErrorValue(cell));
const isNumberList = (cells: readonly CellValue[]): cells is number[] => cells.every((cell) => typeof cell === "number");

/** The rows the columns share by position, a row with a blank cell left out: the first error among the
 *  cells, #N/A for columns of different lengths, #CALC! when no row is left, #VALUE! for one that is no number. */
export function pointColumns(columns: readonly (readonly CellValue[])[]): Read<number[][]> {
  const failed = columns.map(firstError).find((error) => error !== undefined);
  if (failed) return failed;
  const length = columns[0]?.length ?? 0;
  if (columns.some((column) => column.length !== length)) return NA_ERROR;
  const kept = Array.from({ length }, (_, row) => row).filter((row) => columns.every((column) => column[row] !== ""));
  if (kept.length === 0) return CALC_ERROR;
  const read = columns.map((column) => kept.map((row) => column[row] ?? ""));
  return read.every(isNumberList) ? read : VALUE_ERROR;
}

/** An interval forecast's lower and upper bounds: for a row of actual values the two rows of a table two high,
 *  else the two columns of a table two wide, else its two rows; #N/A for any other shape. */
export function intervalBounds(grid: readonly (readonly CellValue[])[], actualIsRow: boolean): Read<[CellValue[], CellValue[]]> {
  const rows = (): [CellValue[], CellValue[]] => [[...(grid[0] ?? [])], [...(grid[1] ?? [])]];
  if (actualIsRow && grid.length === BOUNDS) return rows();
  if (grid.length > 0 && grid.every((row) => row.length === BOUNDS)) return [grid.map((row) => row[0] ?? ""), grid.map((row) => row[1] ?? "")];
  return grid.length === BOUNDS ? rows() : NA_ERROR;
}

/** The holdout's points from the actual and forecast tables: an error in either first, then the interval's
 *  shape (for an interval metric), then the pairing `pointColumns` reads. */
export function forecastColumns(actual: CellValue[][], forecast: CellValue[][], interval: boolean): Read<ForecastPoints> {
  const failed = firstError(actual.flat()) ?? firstError(forecast.flat());
  if (failed) return failed;
  const bounds = interval ? intervalBounds(forecast, actual.length === 1) : [forecast.flat()];
  if (isSpreadsheetErrorValue(bounds)) return bounds;
  const columns = pointColumns([actual.flat(), ...bounds]);
  if (isSpreadsheetErrorValue(columns)) return columns;
  return { actual: columns[0] ?? [], forecast: columns[1] ?? [], upper: columns[2] ?? [] };
}

/** A training series' cells: a blank cell a missing point, an error the answer, anything else no number #VALUE!. */
export function trainingPoints(cells: readonly CellValue[]): Read<(number | null)[]> {
  const failed = firstError(cells);
  if (failed) return failed;
  const points = cells.map((cell) => (cell === "" ? null : cell));
  return points.every((point) => point === null || typeof point === "number") ? points : VALUE_ERROR;
}

const meanOf = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
const errorsOf = ({ actual, forecast }: ForecastPoints): number[] => actual.map((value, at) => value - (forecast[at] ?? 0));

/** The training series' seasonal differences y[t] − y[t − season], a pair with a missing point left out. */
function seasonalDifferences(train: readonly (number | null)[], season: number): number[] {
  return train.slice(season).flatMap((value, at) => {
    const earlier = train[at];
    return value === null || earlier === null || earlier === undefined ? [] : [value - earlier];
  });
}

/** The mean square of `values` as a mantissa and the power of two it is multiplied by twice, so neither the
 *  squares of values far from 1 nor their sum overflow or underflow. */
function meanSquare(values: readonly number[]): { mantissa: number; exponent: number } {
  const exponent = scaleExponent(values);
  return { mantissa: meanOf(scaledBy(values, exponent).map((value) => value * value)), exponent };
}

/** mase: the holdout's mean |error| over the mean |seasonal difference| of train; rmsse: the root of the ratio of
 *  their mean squares. No difference, or a scale of 0, is #DIV/0!. */
function seasonallyScaled(points: ForecastPoints, options: ForecastOptions, squared: boolean): Read<number> {
  const differences = seasonalDifferences(options.train, options.season);
  if (differences.length === 0) return DIV_ZERO_ERROR;
  if (!squared) {
    const scale = mean(differences.map(Math.abs));
    return scale === 0 ? DIV_ZERO_ERROR : mean(errorsOf(points).map(Math.abs)) / scale;
  }
  const errors = meanSquare(errorsOf(points));
  const scale = meanSquare(differences);
  if (scale.mantissa === 0) return DIV_ZERO_ERROR;
  return timesPowerOfTwo(Math.sqrt(errors.mantissa / scale.mantissa), errors.exponent - scale.exponent);
}

/** |f − y| / (|f| + |y|), 0 where both are 0; halved first where the raw sum overflows. */
function symmetricError(value: number, predicted: number): number {
  const denominator = Math.abs(predicted) + Math.abs(value);
  if (denominator === 0) return 0;
  const ratio = Math.abs(predicted - value) / denominator;
  return Number.isFinite(ratio) ? ratio : Math.abs(predicted / 2 - value / 2) / (Math.abs(predicted / 2) + Math.abs(value / 2));
}

function weightedAbsolutePercentage(points: ForecastPoints): Read<number> {
  const scale = mean(points.actual.map(Math.abs));
  return scale === 0 ? DIV_ZERO_ERROR : mean(errorsOf(points).map(Math.abs)) / scale;
}

const pinball = (points: ForecastPoints, q: number): number => mean(errorsOf(points).map((error) => Math.max(q * error, (q - 1) * error)));

const covered = ({ actual, forecast, upper }: ForecastPoints): number[] =>
  actual.map((value, at) => (value >= (forecast[at] ?? 0) && value <= (upper[at] ?? 0) ? 1 : 0));

/** How far y falls outside [low, high], a fall below taking precedence as utilsforecast's when/otherwise. */
const miss = (value: number, low: number, high: number): number => (value < low ? low - value : value > high ? value - high : 0);

/** The mean of the interval's width plus 2/α times the miss, α = 1 − level. */
function winkler({ actual, forecast, upper }: ForecastPoints, level: number): number {
  const penalty = 2 / (1 - level);
  return mean(
    actual.map((value, at) => {
      const low = forecast[at] ?? 0;
      const high = upper[at] ?? 0;
      return high - low + penalty * miss(value, low, high);
    }),
  );
}

type Metric = (points: ForecastPoints, options: ForecastOptions) => Read<number>;

const METRICS: Readonly<Record<ForecastMetric, Metric>> = {
  mase: (points, options) => seasonallyScaled(points, options, false),
  rmsse: (points, options) => seasonallyScaled(points, options, true),
  smape: ({ actual, forecast }) => meanOf(actual.map((value, at) => symmetricError(value, forecast[at] ?? 0))),
  wape: weightedAbsolutePercentage,
  pinball: (points, options) => pinball(points, options.q),
  coverage: (points) => meanOf(covered(points)),
  winkler: (points, options) => winkler(points, options.q),
};

/** FORECAST.SCORE: the metric over the points. Errors, differences and interval terms are formed from the values
 *  as given and each mean scales itself, so a small point beside a large one keeps its digits; an answer past
 *  the largest number stays infinite, for the caller to make #NUM!. */
export const forecastScore = (metric: ForecastMetric, points: ForecastPoints, options: ForecastOptions): Read<number> => METRICS[metric](points, options);
