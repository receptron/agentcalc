/**
 * The cell formulas read whole as a LET body is (EvaluatorContext.keepsOneCellTable), so a call lifted over a one-cell
 * array answers one cell, as it does in Excel and in the formula's LET form (#979). Only a formula answering alike each
 * time it is read is read so, and one whose such read fails or answers an error is read again as before.
 */

import { evaluatesAlike } from "./answersAlike";
import { normalizedValue } from "./cellArray";
import { functionRegistry } from "./registry";
import { isSpreadsheetErrorValue } from "./spreadsheet-errors";
import type { FormulaValue } from "./types";

const isBuiltIn = (name: string): boolean => functionRegistry.isBuiltIn(name);

/** Whether a cell formula, as written and as evaluated, may be read keeping a one-cell table: it calls only built-in
 *  functions, none drawing, sampling or reading the clock, so a second read answers as the first. */
export const keepsCellOneCellTable = (written: string | null, evaluated: string): boolean =>
  written !== null && evaluatesAlike(written, isBuiltIn) && evaluatesAlike(evaluated, isBuiltIn);

/** The cell's value for a read that `lifted` over a one-cell array (oneCellLifts.ts), as the cell holds it; undefined
 *  where such a read answered an error, so the cell is read again as before. Any other read answers as it is. */
export function keptCellValue(value: FormulaValue, lifted: boolean): FormulaValue | undefined {
  if (!lifted) return value;
  const held = normalizedValue(value);
  return isSpreadsheetErrorValue(held) ? undefined : held;
}
