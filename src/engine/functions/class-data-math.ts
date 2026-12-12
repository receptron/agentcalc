/**
 * How MNLOGIT and ORDLOGIT read their data: a class label per observation (a number or a text, TRUE and
 * FALSE as 1 and 0) and its x values, with y one column and a column of x per variable, or y one row and a
 * row of x per variable. An observation with a blank y or x is left out. The classes are the distinct
 * labels in SORT's order (text without regard to case), or for an ordinal outcome in a given order. Pure.
 */

import { REF_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { cellIdentity } from "./array-functions-math";
import { firstErrorCell } from "./completeRows";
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

/** y's cells and one row of x cells per observation; null for x of another shape. */
function observations(yGrid: CellValue[][], xGrid: CellValue[][]): { ys: CellValue[]; xs: CellValue[][]; byRows: boolean } | null {
  const byRows = yGrid.length === 1 && (yGrid[0]?.length ?? 0) > 1;
  const ys = yGrid.flat();
  if (!byRows && yGrid.some((row) => row.length !== 1)) return null;
  const xs = byRows ? transpose(xGrid) : xGrid;
  const width = xs[0]?.length ?? 0;
  return xs.length === ys.length && width > 0 && xs.every((row) => row.length === width) ? { ys, xs, byRows } : null;
}

/** The observations of known_y and known_x: the first error among their cells, #REF! for x of another
 *  shape, #VALUE! for x that is text or a logical; rows with a blank cell left out. */
export function classData(yGrid: CellValue[][], xGrid: CellValue[][]): Read<ClassData> {
  const failed = firstErrorCell(yGrid) ?? firstErrorCell(xGrid);
  if (failed) return failed;
  const read = observations(yGrid, xGrid);
  if (read === null) return REF_ERROR;
  const kept = read.ys.flatMap((y, row) => (isBlank(y) || (read.xs[row] ?? []).some(isBlank) ? [] : [row]));
  const rows = kept.map((row) => read.xs[row] ?? []);
  if (!rows.every((row) => row.every((cell) => typeof cell === "number"))) return VALUE_ERROR;
  const labels = kept.map((row) => labelOf(read.ys[row] ?? ""));
  if (!labels.every((label): label is Label => label !== null)) return VALUE_ERROR;
  return { labels, rows: rows.map((row) => row.filter((cell): cell is number => typeof cell === "number")), byRows: read.byRows };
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

/** The x values of points to predict at: a row per point, or with y one row a column per point; #REF!
 *  for points of another width, #VALUE! for a cell that is not a number. */
export function pointsOf(grid: CellValue[][], variables: number, byRows: boolean): Read<number[][]> {
  const failed = firstErrorCell(grid);
  if (failed) return failed;
  const points = byRows ? transpose(grid) : grid;
  if (!points.every((row) => row.length === variables)) return REF_ERROR;
  const numbers = points.map((row) => row.filter((cell): cell is number => typeof cell === "number"));
  return numbers.every((row) => row.length === variables) ? numbers : VALUE_ERROR;
}
