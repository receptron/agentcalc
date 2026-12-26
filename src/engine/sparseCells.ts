/**
 * A range's cells without the blank ones past the sheet. A range written corner to corner can cover
 * billions of cells (`B2:XFD1048576`), all but a few of them blank, so the read keeps the cells inside
 * the sheet, each at its place in reading order, and every other place is blank (""). The criteria
 * functions and COUNTBLANK count those blank places arithmetically instead of listing them. Pure.
 */
import type { CellValue } from "./types";
import { VALUE_ERROR, type SpreadsheetError } from "./spreadsheet-errors";

export interface SparseCells {
  /** How many places the range has. */
  size: number;
  /** The places of the cells kept, ascending. */
  places: readonly number[];
  /** The kept cells, one per place. */
  values: readonly CellValue[];
  /** The places whose "" is a formula's empty text rather than a blank cell; none when left out. */
  emptyText?: ReadonlySet<number> | undefined;
}

/** A range's cells as the blank-keeping read gives them, and the positions holding a formula's empty text. */
export interface CriteriaCells {
  values: CellValue[];
  emptyText: ReadonlySet<number>;
}

/** A reference's cells row by row as `getRangeGrid` reads them, and the positions (in reading order) holding a
 *  formula's empty text, which the grid gives as "" too. */
export interface GridCells {
  grid: CellValue[][];
  emptyText: ReadonlySet<number>;
}

/** A range's cells kept as SparseCells, and how many places each of its rows has. */
export interface SparseGrid extends SparseCells {
  columns: number;
  /** What each column holds at every place not kept, when that is not a blank cell (rowLocalExpression.ts). */
  fillers?: readonly CellValue[] | undefined;
}

/** A range and the test a criteria sets its cells: `matches` reads "" as a blank cell, and a place
 *  holding a formula's empty text is answered by `matchesEmptyText`. */
export interface SparseCondition {
  cells: SparseCells;
  matches: (value: CellValue) => boolean;
  matchesEmptyText: boolean;
}

/** Every cell of a range read whole, each kept at its own place. */
export const denseCells = (values: readonly CellValue[]): SparseCells => ({ size: values.length, places: values.map((_value, place) => place), values });

/** The cells without their first `count` places, the places after (and their empty text) renumbered from 0. */
export function cellsPast(cells: SparseCells, count: number): SparseCells {
  const kept = cells.places.flatMap((place, index) => (place < count ? [] : [index]));
  const [places, values] = [kept.map((index) => (cells.places[index] ?? 0) - count), kept.map((index) => cells.values[index] ?? "")];
  const emptyText = cells.emptyText && new Set([...cells.emptyText].flatMap((place) => (place < count ? [] : [place - count])));
  return { size: Math.max(0, cells.size - count), places, values, emptyText };
}

/** The cell at each place: a kept one, or blank. Found by searching the ascending places rather than through a Map,
 *  which V8 caps below the places a read can keep. */
export function cellAt(cells: SparseCells): (place: number) => CellValue {
  if (cells.places.length === cells.size) return (place) => cells.values[place] ?? "";
  return (place) => {
    const index = ascendingIndexOf(cells.places, place);
    return index < 0 ? "" : (cells.values[index] ?? "");
  };
}

/** Where `target` stands in the ascending `sorted`, or -1. */
function ascendingIndexOf(sorted: readonly number[], target: number): number {
  let [low, high] = [0, sorted.length - 1];
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const value = sorted[middle] ?? target;
    if (value === target) return middle;
    [low, high] = value < target ? [middle + 1, high] : [low, middle - 1];
  }
  return -1;
}

/** The places any of `lists` holds, ascending, each once. */
export const unitedPlaces = (lists: readonly (readonly number[])[]): number[] => [...new Set(lists.flat())].toSorted((left, right) => left - right);

/** How many places are blank: those holding no kept cell, and the kept cells that read as blank. */
export const blankCount = (cells: SparseCells): number => cells.size - cells.values.filter((value) => value !== "").length;

/** Whether the condition's criteria matches the cell at each place. */
const placeTest = ({ cells, matches, matchesEmptyText }: SparseCondition): ((place: number) => boolean) => {
  const at = cellAt(cells);
  return (place) => (cells.emptyText?.has(place) === true ? matchesEmptyText : matches(at(place)));
};

const meetsAll = (conditions: readonly SparseCondition[]): ((place: number) => boolean) => {
  const tests = conditions.map(placeTest);
  return (place) => tests.every((test) => test(place));
};

/** Whether every condition's range has `size` places; a different size has no place-by-place reading. */
const sizesAgree = (size: number, conditions: readonly SparseCondition[]): boolean => conditions.every(({ cells }) => cells.size === size);

/**
 * How many places meet every condition. A place no range keeps a cell at is blank in all of them, so
 * those places all meet the conditions or none do, and are counted without being listed. #VALUE!
 * when the ranges differ in size, as COUNTIFS answers.
 */
export function countMeetingAll(conditions: readonly SparseCondition[]): number | SpreadsheetError {
  const size = conditions[0]?.cells.size ?? 0;
  if (!sizesAgree(size, conditions)) return VALUE_ERROR;
  const kept = unitedPlaces(conditions.map(({ cells }) => cells.places));
  const keptMeeting = kept.filter(meetsAll(conditions)).length;
  const blanksMeet = conditions.every(({ matches }) => matches(""));
  return keptMeeting + (blanksMeet ? size - kept.length : 0);
}

/** The places of `candidates`, ascending, that meet every condition; #VALUE! when a condition's range
 *  does not have `size` places. */
export function placesMeetingAll(size: number, candidates: readonly number[], conditions: readonly SparseCondition[]): number[] | SpreadsheetError {
  return sizesAgree(size, conditions) ? candidates.filter(meetsAll(conditions)) : VALUE_ERROR;
}

/** The places, ascending, where the criteria matches and either range keeps a cell: a place blank in
 *  both adds no value. Values past the criteria range's size are not paired with it. */
export function placesMatchingWithValues(criteria: SparseCondition, values: SparseCells): number[] {
  const { size } = criteria.cells;
  const candidates = unitedPlaces([criteria.cells.places, values.places.filter((place) => place < size)]);
  return candidates.filter(meetsAll([criteria]));
}
