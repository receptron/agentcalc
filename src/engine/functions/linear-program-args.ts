/**
 * LINPROG's and MILP's arguments read from their tables: c as one line, a matrix of c's width with a right side
 * of its height, the bounds in their three shapes, and integrality. Blank cells are 0, as SUMPRODUCT reads them;
 * text and logicals are #VALUE!; an error cell is the answer. Pure over the tables.
 */

import { BLANK_ELEMENT, isBlankElement } from "../blankElement";
import { isBlankBound } from "./boundBlank";
import { isSpreadsheetErrorValue, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import type { LinearRows, VariableBound } from "./linear-program-math";
import { infiniteWord } from "./infinite-words";
import { INFINITE_BOUND } from "./minimize";
import { allRead, type Read } from "./table-args";

/** A coefficient cell: a number, 0 when blank, its own error, else #VALUE!. */
function coefficientCell(cell: CellValue): Read<number> {
  if (isBlankElement(cell)) return 0;
  return isSpreadsheetErrorValue(cell) || typeof cell === "number" ? cell : VALUE_ERROR;
}

/** Whether a table is one row or one column. */
const isLine = (table: CellArray): boolean => table.length === 1 || table.every((row) => row.length === 1);

/** A one-line table's coefficients in order; another shape is #VALUE!. */
export function lineArg(table: CellArray): Read<number[]> {
  return isLine(table) ? allRead(table.flat().map(coefficientCell)) : VALUE_ERROR;
}

/** A matrix's coefficients, every row `width` wide; another width is #VALUE!. */
export function matrixArg(matrix: CellArray, width: number): Read<number[][]> {
  if (matrix.some((row) => row.length !== width)) return VALUE_ERROR;
  return allRead(matrix.map((row) => allRead(row.map(coefficientCell))));
}

/** A matrix of `width` columns and its right side, one value per row; both absent is no rows, one alone #VALUE!. */
export function rowsArg(matrix: CellArray | undefined, rhs: CellArray | undefined, width: number): Read<LinearRows> {
  if (matrix === undefined && rhs === undefined) return { coefficients: [], rhs: [] };
  if (matrix === undefined || rhs === undefined) return VALUE_ERROR;
  const coefficients = matrixArg(matrix, width);
  if (isSpreadsheetErrorValue(coefficients)) return coefficients;
  const sides = lineArg(rhs);
  if (isSpreadsheetErrorValue(sides)) return sides;
  return sides.length === coefficients.length ? { coefficients, rhs: sides } : VALUE_ERROR;
}

/** A bound cell: a number (±1E+308 and beyond for none), "inf"/"-inf" or blank for none, its own error; else #VALUE!, empty text too. */
export function boundValue(cell: CellValue, none: number): Read<number> {
  if (isBlankBound(cell)) return none;
  if (typeof cell === "string") return infiniteWord(cell) ?? VALUE_ERROR;
  if (isSpreadsheetErrorValue(cell)) return cell;
  if (typeof cell !== "number") return VALUE_ERROR;
  return Math.abs(cell) >= INFINITE_BOUND ? Math.sign(cell) * Infinity : cell;
}

/** One (lower, upper) pair read by `bound`; a lower bound of +∞ or an upper of −∞ is #VALUE!. */
function boundPair(pair: CellValue[], bound: (cell: CellValue, none: number) => Read<number>): Read<VariableBound> {
  const lower = bound(pair[0] ?? BLANK_ELEMENT, -Infinity);
  if (isSpreadsheetErrorValue(lower)) return lower;
  const upper = bound(pair[1] ?? BLANK_ELEMENT, Infinity);
  if (isSpreadsheetErrorValue(upper)) return upper;
  return lower === Infinity || upper === -Infinity ? VALUE_ERROR : { lower, upper };
}

/** Every variable's box: one value is each lower bound, a 1×2 pair every box, an n×2 table each box; else #VALUE!. */
export function boundsArg(table: CellArray, count: number, bound: (cell: CellValue, none: number) => Read<number>): Read<VariableBound[]> {
  const width = table[0]?.length ?? 0;
  if (table.length === 1 && width === 1) return boundsArg([[table[0]?.[0] ?? BLANK_ELEMENT, BLANK_ELEMENT]], count, bound);
  if (table.length === 1 && width === 2) return allRead(Array.from({ length: count }, () => boundPair(table[0] ?? [], bound)));
  if (table.length === count && width === 2) return allRead(table.map((pair) => boundPair(pair, bound)));
  return VALUE_ERROR;
}

/** Which variables are whole: one value for all or one per variable, each 0 or 1; else #VALUE!. */
export function integralityArg(table: CellArray, count: number): Read<boolean[]> {
  const flags = lineArg(table);
  if (isSpreadsheetErrorValue(flags)) return flags;
  if (flags.some((flag) => flag !== 0 && flag !== 1)) return VALUE_ERROR;
  if (flags.length === 1) return Array.from({ length: count }, () => flags[0] === 1);
  return flags.length === count ? flags.map((flag) => flag === 1) : VALUE_ERROR;
}
