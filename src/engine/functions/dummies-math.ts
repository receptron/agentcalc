/**
 * DUMMIES' rules, pandas' `get_dummies(..., dtype=int)`: one 0/1 column per level of a categorical
 * column, a header row on top. Pure.
 */

import { firstError } from "../logicalValues";
import { CALC_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { cellIdentity, compareForSort } from "./array-functions-math";
import { valueText } from "./value-text-math";

const ASCENDING = 1;
const PREFIX_SEPARATOR = "_";

export interface DummiesOptions {
  dropFirst: boolean;
  /** The variable's name, which prefixes each header as pandas' `prefix`; undefined, the level alone. */
  name?: CellValue;
}

const isMissing = (cell: CellValue): boolean => cell === "";

/** The distinct values other than blanks, compared as UNIQUE compares them (the first spelling kept), in SORT's ascending order. */
export function dummyLevels(cells: readonly CellValue[]): CellValue[] {
  const firstSpellings = cells
    .filter((cell) => !isMissing(cell))
    .reduce((byIdentity, cell) => (byIdentity.has(cellIdentity(cell)) ? byIdentity : byIdentity.set(cellIdentity(cell), cell)), new Map<string, CellValue>());
  return [...firstSpellings.values()].toSorted((left, right) => compareForSort(left, right, ASCENDING));
}

/** A level's column header: the level, or `name_level` as pandas prefixes it. */
const headerOf = (level: CellValue, name: CellValue | undefined): CellValue =>
  name === undefined ? level : `${valueText(name, "concise")}${PREFIX_SEPARATOR}${valueText(level, "concise")}`;

/** DUMMIES: the headers, then a row per cell with 1 under its level; a blank cell's row is all 0.
 *  An error among the cells (or the name) is the answer; no level left is #CALC!. */
export function dummyColumns(cells: readonly CellValue[], { dropFirst, name }: DummiesOptions): CellArray | SpreadsheetError {
  const failed = firstError(name === undefined ? [...cells] : [name, ...cells]);
  if (failed) return failed;
  const levels = dummyLevels(cells).slice(dropFirst ? 1 : 0);
  if (levels.length === 0) return CALC_ERROR;
  const identities = levels.map(cellIdentity);
  const rows = cells.map((cell) => identities.map((identity) => (!isMissing(cell) && cellIdentity(cell) === identity ? 1 : 0)));
  return [levels.map((level) => headerOf(level, name)), ...rows];
}
