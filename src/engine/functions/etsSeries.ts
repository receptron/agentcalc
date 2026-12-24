/**
 * FORECAST.ETS's series: the values and timeline read as pairs (a text, boolean or blank cell drops its
 * pair), put in time order, given a step, and rebuilt on a regular grid when times are missing or repeated.
 * Ported from `read_pairs` and `prepare_series` in formulon's `src/eval/ets_series.cpp` (Apache-2.0,
 * https://github.com/libraz/formulon), which reproduce Excel's recorded answers.
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { cellAt, denseCells, type SparseCells } from "../sparseCells";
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

/** `side` as cells kept at their places. */
export const keptCells = (side: SeriesSide): SparseCells => (isKept(side) ? side : denseCells(side));

/** The place of the first error cell `cells` keeps, or undefined. */
const firstErrorPlace = ({ places, values }: SparseCells): number | undefined => places[values.findIndex(isSpreadsheetErrorValue)];

/** What stops the cells being read as pairs: #N/A for different sizes, else the first error by position
 *  (the value cell ahead of the time cell); null when nothing does. */
export function cellsError(valueSide: SeriesSide, timeSide: SeriesSide): SpreadsheetError | null {
  const [values, times] = [keptCells(valueSide), keptCells(timeSide)];
  if (values.size !== times.size) return NA_ERROR;
  const failures = [firstErrorPlace(values), firstErrorPlace(times)].filter((place) => place !== undefined);
  if (failures.length === 0) return null;
  const place = Math.min(...failures);
  return [cellAt(values)(place), cellAt(times)(place)].find(isSpreadsheetErrorValue) ?? null;
}

/** The pairs, or what stops them being read (see cellsError). A pair whose time is not a number is dropped, so only
 *  the places the timeline keeps can hold one. */
export function readPairs(valueSide: SeriesSide, timeSide: SeriesSide, completion: number, aggregation: number): Pairs | SpreadsheetError {
  const error = cellsError(valueSide, timeSide);
  if (error) return error;
  const times = keptCells(timeSide);
  const valueAt = cellAt(keptCells(valueSide));
  const pairs: Pairs = { times: [], values: [], stats: emptyStepStats() };
  times.places.forEach((place, at) => {
    const time = times.values[at];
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
