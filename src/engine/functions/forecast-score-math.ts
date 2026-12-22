/**
 * FORECAST.SCORE's metrics as utilsforecast's `losses` computes them over one series: mase and rmsse scaled by
 * the in-sample seasonal naive errors of a training series, smape, wape, the pinball (quantile) loss, and an
 * interval's coverage and Winkler score. Pure.
 */

import { CALC_ERROR, DIV_ZERO_ERROR, isSpreadsheetErrorValue, NA_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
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

/** An interval forecast's lower and upper bounds: the two columns of a table two wide, else the two rows of a
 *  table two high; #N/A for any other shape. */
export function intervalBounds(grid: readonly (readonly CellValue[])[]): Read<[CellValue[], CellValue[]]> {
  if (grid.length > 0 && grid.every((row) => row.length === BOUNDS)) return [grid.map((row) => row[0] ?? ""), grid.map((row) => row[1] ?? "")];
  return grid.length === BOUNDS ? [[...(grid[0] ?? [])], [...(grid[1] ?? [])]] : NA_ERROR;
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

/** The holdout's mean of `loss` over the training series' mean of it on the seasonal differences; no
 *  difference, or a mean of 0, is #DIV/0!. */
function seasonallyScaled(points: ForecastPoints, options: ForecastOptions, loss: (error: number) => number): Read<number> {
  const differences = seasonalDifferences(options.train, options.season);
  const scale = differences.length === 0 ? 0 : meanOf(differences.map(loss));
  return scale === 0 ? DIV_ZERO_ERROR : meanOf(errorsOf(points).map(loss)) / scale;
}

/** |f − y| / (|f| + |y|) at each point, 0 where both are 0. */
const symmetricErrors = ({ actual, forecast }: ForecastPoints): number[] =>
  actual.map((value, at) => {
    const predicted = forecast[at] ?? 0;
    const denominator = Math.abs(predicted) + Math.abs(value);
    return denominator === 0 ? 0 : Math.abs(predicted - value) / denominator;
  });

function weightedAbsolutePercentage(points: ForecastPoints): Read<number> {
  const scale = meanOf(points.actual.map(Math.abs));
  return scale === 0 ? DIV_ZERO_ERROR : meanOf(errorsOf(points).map(Math.abs)) / scale;
}

const pinball = (points: ForecastPoints, q: number): number => meanOf(errorsOf(points).map((error) => Math.max(q * error, (q - 1) * error)));

const covered = ({ actual, forecast, upper }: ForecastPoints): number[] =>
  actual.map((value, at) => (value >= (forecast[at] ?? 0) && value <= (upper[at] ?? 0) ? 1 : 0));

/** The interval's width plus 2/α times how far the actual falls outside it, α = 1 − level. */
function winkler({ actual, forecast, upper }: ForecastPoints, level: number): number {
  const penalty = 2 / (1 - level);
  return meanOf(
    actual.map((value, at) => {
      const low = forecast[at] ?? 0;
      const high = upper[at] ?? 0;
      return high - low + penalty * (Math.max(low - value, 0) + Math.max(value - high, 0));
    }),
  );
}

type Metric = (points: ForecastPoints, options: ForecastOptions) => Read<number>;

/** Each metric, and how it grows with the data: an answer in data^degree. */
const METRICS: Readonly<Record<ForecastMetric, { score: Metric; degree: number }>> = {
  mase: { score: (points, options) => seasonallyScaled(points, options, Math.abs), degree: 0 },
  rmsse: {
    score: (points, options) => {
      const ratio = seasonallyScaled(points, options, (error) => error * error);
      return isSpreadsheetErrorValue(ratio) ? ratio : Math.sqrt(ratio);
    },
    degree: 0,
  },
  smape: { score: (points) => meanOf(symmetricErrors(points)), degree: 0 },
  wape: { score: weightedAbsolutePercentage, degree: 0 },
  pinball: { score: (points, options) => pinball(points, options.q), degree: 1 },
  coverage: { score: (points) => meanOf(covered(points)), degree: 0 },
  winkler: { score: (points, options) => winkler(points, options.q), degree: 1 },
};

/** FORECAST.SCORE: the metric over the points, every value divided by one power of two near their largest
 *  magnitude and the answer multiplied back by its degree, so no square on the way overflows or underflows. */
export function forecastScore(metric: ForecastMetric, points: ForecastPoints, options: ForecastOptions): Read<number> {
  const known = options.train.filter((value): value is number => value !== null);
  const exponent = scaleExponent([...points.actual, ...points.forecast, ...points.upper, ...known]);
  const scaled = { actual: scaledBy(points.actual, exponent), forecast: scaledBy(points.forecast, exponent), upper: scaledBy(points.upper, exponent) };
  const train = options.train.map((value) => (value === null ? null : timesPowerOfTwo(value, -exponent)));
  const { score, degree } = METRICS[metric];
  const answer = score(scaled, { ...options, train });
  return isSpreadsheetErrorValue(answer) ? answer : timesPowerOfTwo(answer, degree * exponent);
}
