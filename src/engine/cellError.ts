/**
 * The error a value read from a cell is. Excel stores `#N/A` typed into a cell as the error itself,
 * while `="#N/A"` answers text that only spells it; arithmetic over that text is #VALUE!.
 */

import { isSpreadsheetError, isSpreadsheetErrorValue, type SpreadsheetErrorCode } from "./spreadsheet-errors";

/** Where the formula behind a referenced cell is found: its own, or the spill anchor's it shows. */
export interface FormulaLookup {
  answeringFormula?: ((ref: string) => string | null) | undefined;
  cellFormula?: ((ref: string) => string | null) | undefined;
}

/** The error `value` is: an error value's code, or the code a typed (not calculated) cell's text spells. */
export function cellErrorCode(value: unknown, typed: boolean): SpreadsheetErrorCode | null {
  if (isSpreadsheetErrorValue(value)) return value.code;
  return typed && isSpreadsheetError(value) ? value : null;
}

/** Whether the cell `ref` names holds a typed value, no formula answering it; null `ref` is no cell. */
export function isTypedCell(ref: string | null, lookup: FormulaLookup): boolean {
  if (ref === null) return false;
  const formulaOf = lookup.answeringFormula ?? lookup.cellFormula;
  return (formulaOf?.(ref) ?? null) === null;
}
