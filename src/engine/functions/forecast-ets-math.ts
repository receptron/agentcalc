/**
 * FORECAST.ETS's series: values over a timeline made one step apart (aggregating times that share a step,
 * filling missing steps), and the season's length detected in it. The fit lives in etsHoltWinters.ts.
 */

import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { lagProducts } from "./fft-math";
import { sampleMean } from "./sampleMean";

export const MAX_SEASONALITY = 8760;
const MAX_MISSING_SHARE = 0.3;
const STEP_TOLERANCE = 1e-9;
const SIGNIFICANT_CORRELATION_Z = 1.96;
const MIN_SEASON = 2;
// The transform's rounding is far below this, so two lags equal in exact arithmetic compare equal.
const CORRELATION_RESOLUTION = 1e12;

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);
const mean = sampleMean;

function median(values: readonly number[]): number {
  const sorted = values.toSorted((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[middle] ?? 0) : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

/** How values at one time are combined, by the aggregation argument: 0 and 1 AVERAGE, then COUNT,
 *  COUNTA, MAX, MEDIAN, MIN and SUM. */
const AGGREGATIONS: readonly ((values: readonly number[]) => number)[] = [
  mean,
  mean,
  (values) => values.length,
  (values) => values.length,
  (values) => values.reduce((most, value) => Math.max(most, value), -Infinity),
  median,
  (values) => values.reduce((least, value) => Math.min(least, value), Infinity),
  sum,
];

export const LAST_AGGREGATION = AGGREGATIONS.length - 1;

export const aggregationOf = (code: number): ((values: readonly number[]) => number) => AGGREGATIONS[code] ?? mean;

/** A value at a time; null for a blank value, a missing point the time still places. */
export interface TimedValue {
  time: number;
  value: number | null;
}

/** Values one step apart, ending at `lastTime`. */
export interface RegularSeries {
  values: number[];
  lastTime: number;
  step: number;
}

/** Each distinct time with the values at it, in time order. */
function groupedByTime(points: readonly TimedValue[]): { time: number; values: number[] }[] {
  const sorted = points.toSorted((left, right) => left.time - right.time);
  return sorted.reduce<{ time: number; values: number[] }[]>((groups, point) => {
    const last = groups.at(-1);
    const group = last && last.time === point.time ? last : { time: point.time, values: [] };
    if (group !== last) groups.push(group);
    if (point.value !== null) group.values.push(point.value);
    return groups;
  }, []);
}

/** Each time's position in steps from the first, or null when a gap is not a whole number of steps. */
function stepOffsets(times: readonly number[], step: number): number[] | null {
  const first = times[0] ?? 0;
  const offsets = times.map((time) => (time - first) / step);
  const whole = offsets.every((offset) => Math.abs(offset - Math.round(offset)) <= STEP_TOLERANCE * Math.max(offset, 1));
  return whole ? offsets.map(Math.round) : null;
}

/** `length` values one step apart from the known ones at `offsets` (ascending), a missing point
 *  filled with zero, or on the straight line between its known neighbours (the nearest one at an end). */
function filled(known: readonly number[], offsets: readonly number[], length: number, withZeros: boolean): number[] {
  const cursor = { next: 0 };
  return Array.from({ length }, (_, position) => {
    while ((offsets[cursor.next] ?? Infinity) < position) cursor.next += 1;
    const after = cursor.next;
    if (offsets[after] === position) return known[after] ?? 0;
    if (withZeros) return 0;
    if (after === 0 || after >= offsets.length) return known[Math.min(after, offsets.length - 1)] ?? 0;
    const [from, to] = [offsets[after - 1] ?? 0, offsets[after] ?? 0];
    const share = (position - from) / (to - from);
    return (known[after - 1] ?? 0) * (1 - share) + (known[after] ?? 0) * share;
  });
}

/** The points as a series one step apart: values at one time combined by `aggregate`, the step the
 *  smallest gap between times (a blank value's included), and missing points filled. #NUM! when fewer
 *  than two times have a value, a gap is not a whole number of steps, or more than 30% of the points
 *  are missing. */
export function regularSeries(
  points: readonly TimedValue[],
  aggregate: (values: readonly number[]) => number,
  withZeros: boolean,
): RegularSeries | SpreadsheetError {
  const groups = groupedByTime(points);
  const times = groups.map((group) => group.time);
  const valued = groups.map((group, index) => ({ group, index })).filter(({ group }) => group.values.length > 0);
  if (valued.length < 2) return NUM_ERROR;
  const step = times.slice(1).reduce((least, time, index) => Math.min(least, time - (times[index] ?? 0)), Infinity);
  const offsets = stepOffsets(times, step);
  if (!offsets) return NUM_ERROR;
  const length = (offsets.at(-1) ?? 0) + 1;
  if (length - valued.length > MAX_MISSING_SHARE * length) return NUM_ERROR;
  const values = filled(
    valued.map(({ group }) => aggregate(group.values)),
    valued.map(({ index }) => offsets[index] ?? 0),
    length,
    withZeros,
  );
  return { values, lastTime: times.at(-1) ?? 0, step };
}

/** The values less their least-squares line over 0, 1, 2, …. */
function detrended(values: readonly number[]): number[] {
  const indexMean = (values.length - 1) / 2;
  const valueMean = mean(values);
  const spread = sum(values.map((_, index) => (index - indexMean) ** 2));
  const slope = sum(values.map((value, index) => (index - indexMean) * (value - valueMean))) / spread;
  return values.map((value, index) => value - valueMean - slope * (index - indexMean));
}

/** The season's length: the lag from 2 to half the length (at most 8760) whose autocorrelation, with
 *  the trend line removed, is the highest local peak above 1.96/√n; 0 when there is none. */
export function detectedSeasonality(values: readonly number[]): number {
  const longest = Math.min(Math.floor(values.length / 2), MAX_SEASONALITY);
  const products = lagProducts(detrended(values), longest + 1);
  const spread = products[0] ?? 0;
  const correlation = (lag: number): number => (spread > 0 ? Math.round(((products[lag] ?? 0) / spread) * CORRELATION_RESOLUTION) / CORRELATION_RESOLUTION : 0);
  const threshold = SIGNIFICANT_CORRELATION_Z / Math.sqrt(values.length);
  const lags = Array.from({ length: Math.max(longest - 1, 0) }, (_, index) => index + MIN_SEASON);
  const peaks = lags.filter((lag) => correlation(lag) > threshold && correlation(lag) >= correlation(lag - 1) && correlation(lag) >= correlation(lag + 1));
  return peaks.reduce((best, lag) => (best === 0 || correlation(lag) > correlation(best) ? lag : best), 0);
}
