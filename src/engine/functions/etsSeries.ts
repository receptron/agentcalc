/**
 * FORECAST.ETS's series: the values and timeline read as pairs (a text, boolean or blank cell drops its
 * pair), put in time order, given a step, and rebuilt on a regular grid when times are missing or repeated.
 * Ported from `read_pairs` and `prepare_series` in formulon's `src/eval/ets_series.cpp` (Apache-2.0,
 * https://github.com/libraz/formulon), which reproduce Excel's recorded answers.
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { cellAt, type SparseCells } from "../sparseCells";
import type { CellValue } from "../types";
import { AGGREGATION, buildGrid } from "./etsGrid";
import { sortPairs } from "./etsSort";
import { addStep, detectStep, emptyStepStats, type StepStats, type Timeline } from "./etsStep";

const MAX_MISSING_PERCENT = 30;
const PERCENT = 100;

/** Values one grid step apart and the grid they lie on. */
export interface PreparedSeries {
  values: number[];
  timeline: Timeline;
}

/** The points kept, in reading order, and the gaps between them. */
interface Pairs {
  times: number[];
  values: number[];
  stats: StepStats;
}

const isNumberCell = (cell: CellValue): cell is number => typeof cell === "number" && !Number.isNaN(cell);

/** A value cell as the number it adds under `aggregation`, or null when its pair is dropped. A blank is 0
 *  when missing points are filled with zeros; text counts as 1 under COUNTA. */
function valueReading(cell: CellValue, completion: number, aggregation: number): number | null {
  const countMode = aggregation === AGGREGATION.count || aggregation === AGGREGATION.countA;
  if (cell === "" && completion === 0) return countMode ? 1 : 0;
  if (isNumberCell(cell)) return countMode ? 1 : cell;
  return typeof cell === "string" && cell !== "" && aggregation === AGGREGATION.countA ? 1 : null;
}

/** The values or the timeline: every cell, or, for a reference reaching past the sheet, its stored cells at their
 *  places in reading order, every other place blank. */
export type SeriesSide = readonly CellValue[] | SparseCells;

const isKept = (side: SeriesSide): side is SparseCells => !Array.isArray(side);

/** How many places `side` has, blank ones included. */
export const sideSize = (side: SeriesSide): number => (isKept(side) ? side.size : side.length);

/** The cells `side` holds: every cell, or the stored ones. */
export const heldCells = (side: SeriesSide): readonly CellValue[] => (isKept(side) ? side.values : side);

/** Each cell `side` holds with its place. */
function forEachHeld(side: SeriesSide, visit: (cell: CellValue, place: number) => void): void {
  if (isKept(side)) side.places.forEach((place, at) => visit(side.values[at] ?? "", place));
  else side.forEach(visit);
}

/** The first error cell `side` holds and its place, or undefined. */
function firstError(side: SeriesSide): { error: SpreadsheetError; place: number } | undefined {
  const at = heldCells(side).findIndex(isSpreadsheetErrorValue);
  const error = heldCells(side)[at];
  if (!isSpreadsheetErrorValue(error)) return undefined;
  return { error, place: isKept(side) ? (side.places[at] ?? at) : at };
}

/** What stops the cells being read as pairs: #N/A for different sizes, else the first error by position
 *  (the value cell ahead of the time cell); null when nothing does. */
export function cellsError(values: SeriesSide, times: SeriesSide): SpreadsheetError | null {
  if (sideSize(values) !== sideSize(times)) return NA_ERROR;
  const [valueError, timeError] = [firstError(values), firstError(times)];
  if (timeError === undefined || (valueError !== undefined && valueError.place <= timeError.place)) return valueError?.error ?? null;
  return timeError.error;
}

/** The cell `side` has at each place, a blank one for a place a kept side does not hold. */
const cellReader = (side: SeriesSide): ((place: number) => CellValue) => (isKept(side) ? cellAt(side) : (place) => side[place] ?? "");

/** The pairs, or what stops them being read (see cellsError). A pair whose time is not a number is dropped, so only
 *  the places the timeline holds can hold one. */
export function readPairs(values: SeriesSide, times: SeriesSide, completion: number, aggregation: number): Pairs | SpreadsheetError {
  const error = cellsError(values, times);
  if (error) return error;
  const valueAt = cellReader(values);
  const pairs: Pairs = { times: [], values: [], stats: emptyStepStats() };
  forEachHeld(times, (time, place) => {
    const reading = valueReading(valueAt(place), completion, aggregation);
    if (time === undefined || !isNumberCell(time) || reading === null) return;
    if (pairs.times.length > 0) addStep(pairs.stats, time - (pairs.times.at(-1) ?? 0));
    pairs.times.push(time);
    pairs.values.push(reading);
  });
  return pairs;
}

/** The pairs in time order, equal times left in the order formulon's sort leaves them; #VALUE! when a
 *  negative gap remains. */
function ordered(pairs: Pairs): Pairs | SpreadsheetError {
  if (!pairs.stats.needsSort) return pairs;
  sortPairs(pairs.times, pairs.values, 0, pairs.times.length - 1);
  const stats = emptyStepStats();
  pairs.times.slice(1).forEach((time, index) => addStep(stats, time - (pairs.times[index] ?? 0)));
  return stats.needsSort ? VALUE_ERROR : { ...pairs, stats };
}

/** The series the cells make: #DIV/0! with fewer than two points, #NUM! when no step fits or more than 30%
 *  of the grid would be filled. */
export function prepareSeries(values: SeriesSide, times: SeriesSide, completion: number, aggregation: number): PreparedSeries | SpreadsheetError {
  const read = readPairs(values, times, completion, aggregation);
  if (isSpreadsheetErrorValue(read)) return read;
  if (read.times.length <= 1) return DIV_ZERO_ERROR;
  const pairs = ordered(read);
  if (isSpreadsheetErrorValue(pairs)) return pairs;
  const step = detectStep(pairs.times, pairs.stats);
  if (isSpreadsheetErrorValue(step)) return step;
  const grid = step.irregular ? buildGrid(pairs.times, pairs.values, step.timeline, completion, aggregation) : { ...pairs, missing: 0 };
  if (isSpreadsheetErrorValue(grid)) return grid;
  if (MAX_MISSING_PERCENT * grid.times.length < PERCENT * grid.missing) return NUM_ERROR;
  if (grid.times.length <= 1) return DIV_ZERO_ERROR;
  return { values: grid.values, timeline: { ...step.timeline, last: grid.times.at(-1) ?? 0 } };
}
