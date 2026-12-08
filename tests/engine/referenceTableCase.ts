// A reference case whose answer is a table: a formula over rows of cells, answering rows of cells
// or an error's code (the fixture writes `"#CALC!"` for an answer with no cells).

import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { CellArray, CellValue } from "../../src/engine/types.ts";

export type ReferenceCell = number | string;

export interface TableCase {
  formula: string;
  rows: ReferenceCell[][];
  expected: ReferenceCell[][] | string;
}

export const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;
const isCell = (cell: unknown): cell is ReferenceCell => typeof cell === "number" || typeof cell === "string";
export const isRows = (value: unknown): value is ReferenceCell[][] => Array.isArray(value) && value.every((row) => Array.isArray(row) && row.every(isCell));

export const isTableCase = (value: unknown): value is TableCase =>
  isObject(value) &&
  typeof Reflect.get(value, "formula") === "string" &&
  isRows(Reflect.get(value, "rows")) &&
  (isRows(Reflect.get(value, "expected")) || typeof Reflect.get(value, "expected") === "string");

/** A spilled answer with each error written as its code, as the fixtures write it. */
export const asWritten = (table: CellArray): CellValue[][] => table.map((row) => row.map((cell) => (isSpreadsheetErrorValue(cell) ? cell.code : cell)));
