/**
 * How MNLOGIT and ORDLOGIT read their data: a class label per observation (a number or a text, TRUE and
 * FALSE as 1 and 0) and its x values, with y one column and a column of x per variable, or y one row and a
 * row of x per variable. An observation with a blank y or x is left out. The classes are the distinct
 * labels in SORT's order (text without regard to case), or for an ordinal outcome in a given order. Pure.
 */

import { REF_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { cellIdentity } from "./array-functions-math";
import { blockCellAt, blockFirstError, blockShape, blockWithout, isSparse, type BlockShape, type CellBlock } from "./cellBlock";
import { firstErrorCell } from "./completeRows";
import type { SparseGrid } from "../sparseCells";
import { sortedLabels } from "./classification-metrics-math";
import { labelOf, type Label } from "./metric-pairs-math";

type Read<T> = T | SpreadsheetError;

/** The observations: each one's label and x values. */
export interface ClassData {
  labels: Label[];
  rows: number[][];
  /** Whether y was one row, so that new x values come a row per variable. */
  byRows: boolean;
}

/** The outcome coded by class: each observation's class index, and the classes in order. */
export interface Coded {
  codes: number[];
  classes: Label[];
}

const isBlank = (cell: CellValue | undefined): boolean => cell === undefined || cell === "";

const transpose = (grid: readonly (readonly CellValue[])[]): CellValue[][] =>
  Array.from({ length: grid[0]?.length ?? 0 }, (_, col) => grid.map((row) => row[col] ?? ""));

/** How the observations lie: how many there are, how many x values each has, and whether y is one row. */
interface Layout {
  count: number;
  width: number;
  byRows: boolean;
}

/** y one column and a row of x per observation, or y one row and a column of x per observation; null for x of another shape. */
function layoutOf(y: BlockShape, x: BlockShape): Layout | null {
  const byRows = y.height === 1 && y.width > 1;
  if (!byRows && y.height > 0 && !(y.even && y.width === 1)) return null;
  const [count, lines, width] = byRows ? [y.width, x.width, x.width > 0 ? x.height : 0] : [y.height, x.height, x.width];
  return lines === count && width > 0 && (byRows || x.even) ? { count, width, byRows } : null;
}

/** The observations a sparse block can complete: those whose `width` places along a line are all kept. */
function completedLines(block: SparseGrid, lineOf: (place: number) => number, width: number): Set<number> {
  const stored = new Map<number, number>();
  block.places.forEach((place) => stored.set(lineOf(place), (stored.get(lineOf(place)) ?? 0) + 1));
  return new Set([...stored].flatMap(([line, count]) => (count === width ? [line] : [])));
}

/** The observations to look at, ascending: every one, or with a sparse block only those it keeps every cell of. */
function candidates(y: CellBlock, x: CellBlock, { count, width, byRows }: Layout): number[] {
  const xLine = (columns: number) => (byRows ? (place: number) => place % columns : (place: number) => Math.floor(place / columns));
  const sets = [isSparse(y) ? completedLines(y, (place) => place, 1) : null, isSparse(x) ? completedLines(x, xLine(x.columns), width) : null];
  const [first, ...others] = sets.filter((set): set is Set<number> => set !== null);
  if (first === undefined) return Array.from({ length: count }, (_, index) => index);
  return [...first].filter((index) => others.every((set) => set.has(index))).toSorted((left, right) => left - right);
}

/** Each observation with no blank cell: its y cell and its row of x cells. */
function completeObservations(y: CellBlock, x: CellBlock, layout: Layout): { label: CellValue; row: CellValue[] }[] {
  const [yAt, xAt] = [blockCellAt(y), blockCellAt(x)];
  return candidates(y, x, layout).flatMap((index) => {
    const label = layout.byRows ? yAt(0, index) : yAt(index, 0);
    const row = Array.from({ length: layout.width }, (_, at) => (layout.byRows ? xAt(at, index) : xAt(index, at)));
    return isBlank(label) || row.some(isBlank) ? [] : [{ label, row }];
  });
}

/** The observations of known_y and known_x: the first error among their cells, #REF! for x of another
 *  shape, #VALUE! for x that is text or a logical; rows with a blank cell left out. A sparse block is read
 *  by its kept cells, so the blank places past the sheet are never laid out. */
export function classData(y: CellBlock, x: CellBlock): Read<ClassData> {
  const failed = blockFirstError(y) ?? blockFirstError(x);
  if (failed) return failed;
  const layout = layoutOf(blockShape(y), blockShape(x));
  if (layout === null) return REF_ERROR;
  const kept = completeObservations(y, x, layout);
  const rows = kept.map(({ row }) => row.filter((cell): cell is number => typeof cell === "number"));
  if (!rows.every((row) => row.length === layout.width)) return VALUE_ERROR;
  const labels = kept.map(({ label }) => labelOf(label));
  if (!labels.every((label): label is Label => label !== null)) return VALUE_ERROR;
  return { labels, rows, byRows: layout.byRows };
}

/** known_y and known_x without their header: the first column when y is one row, else the first row; y's first
 *  cell names it and x's first column or row names the variables, read only when asked, as that may run the length
 *  of the reference. */
export function blocksWithoutHeader(y: CellBlock, x: CellBlock): { y: CellBlock; x: CellBlock; yName: CellValue; names: () => CellValue[] } {
  const [yShape, xShape, xAt] = [blockShape(y), blockShape(x), blockCellAt(x)];
  const yName = blockCellAt(y)(0, 0);
  if (yShape.height === 1 && yShape.width > 1) {
    return { y: blockWithout(y, 0, 1), x: blockWithout(x, 0, 1), yName, names: () => Array.from({ length: xShape.height }, (_, row) => xAt(row, 0)) };
  }
  return { y: blockWithout(y, 1, 0), x: blockWithout(x, 1, 0), yName, names: () => Array.from({ length: xShape.width }, (_, column) => xAt(0, column)) };
}

/** Each label's class index among `classes`, matched as SORT matches them. */
function codedBy(labels: readonly Label[], classes: Label[]): Read<Coded> {
  const at = new Map(classes.map((label, index) => [cellIdentity(label), index]));
  const codes = labels.map((label) => at.get(cellIdentity(label)) ?? -1);
  return codes.includes(-1) ? VALUE_ERROR : { codes, classes };
}

/** The labels coded by their distinct values in SORT's order. */
export function sortedCodes(labels: readonly Label[]): Coded {
  const classes = sortedLabels(labels);
  const at = new Map(classes.map((label, index) => [cellIdentity(label), index]));
  return { codes: labels.map((label) => at.get(cellIdentity(label)) ?? 0), classes };
}

/** An ordinal outcome's codes: numbers in their order, or labels in the order given (those present, in
 *  that order); #VALUE! for text with no order, a label missing from the order, or an order repeating one. */
export function orderedCodes(labels: readonly Label[], order: readonly CellValue[] | null): Read<Coded> {
  if (order === null) return labels.every((label) => typeof label === "number") ? sortedCodes(labels) : VALUE_ERROR;
  const failed = firstErrorCell([[...order]]);
  if (failed) return failed;
  const named = order.filter((cell) => !isBlank(cell)).map(labelOf);
  if (!named.every((label): label is Label => label !== null)) return VALUE_ERROR;
  const identities = named.map(cellIdentity);
  if (new Set(identities).size !== identities.length) return VALUE_ERROR;
  const present = new Set(labels.map(cellIdentity));
  return codedBy(
    labels,
    named.filter((label) => present.has(cellIdentity(label))),
  );
}

/** Whether points of this shape each have `variables` values: a row per point, or a column per point when by rows. */
const fitsWidth = ({ height, width, even }: BlockShape, variables: number, byRows: boolean): boolean =>
  byRows ? width === 0 || height === variables : height === 0 || (even && width === variables);

/** The block's rows; null for a sparse block not keeping every place, which holds a blank cell. */
function laidOut(block: CellBlock): CellValue[][] | null {
  if (!isSparse(block)) return block;
  if (block.places.length < block.size) return null;
  return Array.from({ length: blockShape(block).height }, (_, row) => block.values.slice(row * block.columns, (row + 1) * block.columns));
}

/** The x values of points to predict at: a row per point, or with y one row a column per point; #REF!
 *  for points of another width, #VALUE! for a cell that is not a number. */
export function pointsOf(block: CellBlock, variables: number, byRows: boolean): Read<number[][]> {
  const failed = blockFirstError(block);
  if (failed) return failed;
  if (!fitsWidth(blockShape(block), variables, byRows)) return REF_ERROR;
  const grid = laidOut(block);
  if (grid === null) return VALUE_ERROR;
  const points = byRows ? transpose(grid) : grid;
  const numbers = points.map((row) => row.filter((cell): cell is number => typeof cell === "number"));
  return numbers.every((row) => row.length === variables) ? numbers : VALUE_ERROR;
}
