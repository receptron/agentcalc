// Where a calculated sheet holds error values, read before display formatting turns each into its
// code as text. After formatting, `=1/0` and `="#DIV/0!"` both show `#DIV/0!`; only this list tells
// a calculated error from text that spells one.

import { isSpreadsheetErrorValue, type SpreadsheetErrorCode } from "./spreadsheet-errors";

/** A cell whose calculated value is an error, rows and columns 0-based. */
export interface ErrorPosition {
  /** The row, 0-based. */
  row: number;
  /** The column, 0-based. */
  col: number;
  /** The error's code. */
  code: SpreadsheetErrorCode;
}

/** Every error value in `calculated`, in reading order (along each row, then down). */
export const errorPositionsOf = (calculated: readonly (readonly unknown[])[]): ErrorPosition[] =>
  calculated.flatMap((cells, row) => cells.flatMap((value, col) => (isSpreadsheetErrorValue(value) ? [{ row, col, code: value.code }] : [])));
