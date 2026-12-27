/**
 * FORECAST.SCORE's metrics as utilsforecast's `losses` computes them over one series: mase and rmsse scaled by
 * the in-sample seasonal naive errors of a training series, smape, wape, the pinball (quantile) loss, and an
 * interval's coverage and Winkler score. Pure.
 */

import { CALC_ERROR, DIV_ZERO_ERROR, isSpreadsheetErrorValue, NA_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { cellAt, type SparseCells, type SparseGrid } from "../sparseCells";
import type { CellValue } from "../types";
import { filledRows, firstError as firstColumnError, isStored, type SubjectColumn } from "./survival-subjects";

type Read<T> = T | SpreadsheetError;

export const FORECAST_METRICS = ["mase", "rmsse", "smape", "wape", "pinball", "coverage", "winkler"] as const;
export type ForecastMetric = (typeof FORECAST_METRICS)[number];
const INTERVAL_METRICS: readonly ForecastMetric[] = ["coverage", "winkler"];
const BOUNDS = 2;
const PERCENT = 100;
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
  train: TrainingSeries;
  season: number;
  q: number;
}

const firstError = (cells: readonly CellValue[]): SpreadsheetError | undefined => cells.find((cell) => isSpreadsheetErrorValue(cell));
const isNumberList = (cells: readonly CellValue[]): cells is number[] => cells.every((cell) => typeof cell === "number");

/** The rows the columns share by position, a row with a blank cell left out: the first error among the
 *  cells, #N/A for columns of different lengths, #CALC! when no row is left, #VALUE! for one that is no number. */
export function pointColumns(columns: readonly SubjectColumn[]): Read<number[][]> {
  const failed = firstColumnError(columns);
  if (failed) return failed;
  const rows = filledRows(columns);
  if (isSpreadsheetErrorValue(rows)) return rows;
  if (rows.length === 0) return CALC_ERROR;
  const read = columns.map((_, at) => rows.map((row) => row[at] ?? ""));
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

/** An actual or forecast table, or the stored cells of a reference too large to lay out. */
export type ForecastSide = CellValue[][] | SparseGrid;

const isTable = (side: ForecastSide): side is CellValue[][] => Array.isArray(side);
const sideCells = (side: ForecastSide): readonly CellValue[] => (isTable(side) ? side.flat() : side.values);
const sideColumn = (side: ForecastSide): SubjectColumn => (isTable(side) ? side.flat() : side);

/** An interval's bounds; a stored forecast is never one row or column nor two, so its bounds are #N/A. */
const sideBounds = (forecast: ForecastSide, actual: ForecastSide): Read<SubjectColumn[]> =>
  isTable(forecast) ? intervalBounds(forecast, isTable(actual) && actual.length === 1) : NA_ERROR;

/** The holdout's points from the actual and forecast tables: an error in either first, then the interval's
 *  shape (for an interval metric), then the pairing `pointColumns` reads. */
export function forecastColumns(actual: ForecastSide, forecast: ForecastSide, interval: boolean): Read<ForecastPoints> {
  const failed = firstError(sideCells(actual)) ?? firstError(sideCells(forecast));
  if (failed) return failed;
  const bounds = interval ? sideBounds(forecast, actual) : [sideColumn(forecast)];
  if (isSpreadsheetErrorValue(bounds)) return bounds;
  const columns = pointColumns([sideColumn(actual), ...bounds]);
  if (isSpreadsheetErrorValue(columns)) return columns;
  return { actual: columns[0] ?? [], forecast: columns[1] ?? [], upper: columns[2] ?? [] };
}

/** A training series: its points laid out (null for a missing one), or the stored cells of one too large to lay
 *  out, a blank or "" among them missing. */
export type TrainingSeries = readonly (number | null)[] | SparseCells;

const isStoredSeries = (train: TrainingSeries): train is SparseCells => "places" in train;

/** A training series' cells: a blank cell a missing point, an error the answer, anything else no number #VALUE!. */
export function trainingPoints(cells: SubjectColumn): Read<TrainingSeries> {
  const failed = firstColumnError([cells]);
  if (failed) return failed;
  if (isStored(cells)) return cells.values.every((cell) => cell === "" || typeof cell === "number") ? cells : VALUE_ERROR;
  const points = cells.map((cell) => (cell === "" ? null : cell));
  return points.every((point) => point === null || typeof point === "number") ? points : VALUE_ERROR;
}

/** pandas' skipna: a NaN row is left out of a sum, and a mean of no rows is NaN. */
const present = (values: readonly number[]): number[] => values.filter((value) => !Number.isNaN(value));
const sumOf = (values: readonly number[]): number => present(values).reduce((sum, value) => sum + value, 0);
const meanOf = (values: readonly number[]): number => sumOf(values) / present(values).length;
const errorsOf = ({ actual, forecast }: ForecastPoints): number[] => actual.map((value, at) => value - (forecast[at] ?? 0));

/** The training series' seasonal differences y[t] − y[t − season], a pair with a missing point left out. */
function seasonalDifferences(train: TrainingSeries, season: number): number[] {
  if (isStoredSeries(train)) return storedSeasonalDifferences(train, season);
  return train.slice(season).flatMap((value, at) => {
    const earlier = train[at];
    return value === null || earlier === null || earlier === undefined ? [] : [value - earlier];
  });
}

/** `seasonalDifferences` of a stored series: only a kept place holds a point, read in order. */
function storedSeasonalDifferences(train: SparseCells, season: number): number[] {
  const at = cellAt(train);
  return train.places.flatMap((place, index) => {
    const [value, earlier] = [train.values[index], place >= season ? at(place - season) : ""];
    return typeof value === "number" && typeof earlier === "number" ? [value - earlier] : [];
  });
}

const squares = (values: readonly number[]): number[] => values.map((value) => value * value);

/** mase: the holdout's mean |error| over the mean |seasonal difference| of train; rmsse: the root of the ratio of
 *  their mean squares. No difference, or a scale of 0, is #DIV/0!. */
function seasonallyScaled(points: ForecastPoints, options: ForecastOptions, squared: boolean): Read<number> {
  const differences = seasonalDifferences(options.train, options.season);
  if (differences.length === 0) return DIV_ZERO_ERROR;
  const scale = meanOf(squared ? squares(differences) : differences.map(Math.abs));
  if (scale === 0) return DIV_ZERO_ERROR;
  return squared ? Math.sqrt(meanOf(squares(errorsOf(points))) / scale) : meanOf(errorsOf(points).map(Math.abs)) / scale;
}

/** |f − y| / (|f| + |y|), 0 where both are 0. */
function symmetricError(value: number, predicted: number): number {
  const denominator = Math.abs(predicted) + Math.abs(value);
  return denominator === 0 ? 0 : Math.abs(predicted - value) / denominator;
}

/** Σ|error| / Σ|actual|, sums rather than means as utilsforecast takes them. */
function weightedAbsolutePercentage(points: ForecastPoints): Read<number> {
  const scale = sumOf(points.actual.map(Math.abs));
  return scale === 0 ? DIV_ZERO_ERROR : sumOf(errorsOf(points).map(Math.abs)) / scale;
}

/** The larger of two, a NaN left out as pandas' max_horizontal leaves it (0 · ∞ at q of 0 or 1). */
const largerPresent = (a: number, b: number): number => (Number.isNaN(a) ? b : Number.isNaN(b) ? a : Math.max(a, b));

const pinball = (points: ForecastPoints, q: number): number => meanOf(errorsOf(points).map((error) => largerPresent(q * error, (q - 1) * error)));

const covered = ({ actual, forecast, upper }: ForecastPoints): number[] =>
  actual.map((value, at) => (value >= (forecast[at] ?? 0) && value <= (upper[at] ?? 0) ? 1 : 0));

/** How far y falls outside [low, high], a fall below taking precedence as utilsforecast's when/otherwise. */
const miss = (value: number, low: number, high: number): number => (value < low ? low - value : value > high ? value - high : 0);

/** The mean of the interval's width plus 2/α times the miss, α = (100 − level %) / 100 as utilsforecast forms it. */
function winkler({ actual, forecast, upper }: ForecastPoints, level: number): number {
  const penalty = 2 / ((PERCENT - PERCENT * level) / PERCENT);
  return meanOf(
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

/** FORECAST.SCORE: the metric over the points, every step in floating point as utilsforecast takes it, rows that are
 *  NaN left out of means and sums as pandas leaves them; a NaN answer is #DIV/0!, an infinite one is left for the
 *  caller to make #NUM!. */
export function forecastScore(metric: ForecastMetric, points: ForecastPoints, options: ForecastOptions): Read<number> {
  const score = METRICS[metric](points, options);
  return typeof score === "number" && Number.isNaN(score) ? DIV_ZERO_ERROR : score;
}
