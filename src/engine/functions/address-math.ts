/**
 * ADDRESS, as Microsoft's page describes it: a cell's reference written as text, in A1 or R1C1
 * style, absolute or relative by part, on a sheet when one is named. Pure: numbers in, text out.
 */

import { indexToColumn } from "../parser";
import { MAX_TABLE_COLUMNS, MAX_TABLE_ROWS } from "../cellArray";
import { VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { snappedWhole } from "../digitCount";

// abs_num: 1 both parts absolute, 2 row absolute, 3 column absolute, 4 both relative.
const ABSOLUTE_ROWS = new Set([1, 2]);
const ABSOLUTE_COLUMNS = new Set([1, 3]);
const LOWEST_ABS = 1;
const HIGHEST_ABS = 4;
const PLAIN_SHEET_NAME = /^[\p{L}_][\p{L}\p{N}_.]*$/u;
// A name that begins as a reference could begin one: A1 style (`Q1`, `AB12x`) or R1C1 style
// (`R1_x`, `C16384Z`, or `R`, `C`, `RC` alone). Excel quotes those.
const REFERENCE_START = /^(?:[A-Z]{1,3}\d|[RC]\d|R$|C$|RC$)/i;

/** A sheet name as a reference writes it: in quotes, any quote in it doubled, unless it is plain. */
export function quotedSheetName(name: string): string {
  const isPlain = PLAIN_SHEET_NAME.test(name) && !REFERENCE_START.test(name);
  return isPlain ? name : `'${name.replaceAll("'", "''")}'`;
}

function a1Text(row: number, column: number, absNum: number): string {
  const columnText = `${ABSOLUTE_COLUMNS.has(absNum) ? "$" : ""}${indexToColumn(column - 1)}`;
  return `${columnText}${ABSOLUTE_ROWS.has(absNum) ? "$" : ""}${row}`;
}

function r1c1Text(row: number, column: number, absNum: number): string {
  const rowText = ABSOLUTE_ROWS.has(absNum) ? `R${row}` : `R[${row}]`;
  return `${rowText}${ABSOLUTE_COLUMNS.has(absNum) ? `C${column}` : `C[${column}]`}`;
}

/** ADDRESS: the reference to `row`, `column` (each below 1 as written is #VALUE!, else read as
 *  `snappedWhole` reads it); #VALUE! off the sheet or for an abs_num (truncated) outside 1 to 4. A
 *  `sheet` given, even as empty text, is written before a `!`. */
export function addressText(row: number, column: number, absNum: number, isA1: boolean, sheet?: string): string | SpreadsheetError {
  const [r, c, kind] = [snappedWhole(row), snappedWhole(column), Math.trunc(absNum)];
  const offSheet = row < 1 || column < 1 || r > MAX_TABLE_ROWS || c > MAX_TABLE_COLUMNS;
  if (offSheet || kind < LOWEST_ABS || kind > HIGHEST_ABS) return VALUE_ERROR;
  const cell = isA1 ? a1Text(r, c, kind) : r1c1Text(r, c, kind);
  return sheet === undefined ? cell : `${sheet === "" ? "" : quotedSheetName(sheet)}!${cell}`;
}
