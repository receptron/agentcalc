/**
 * Some of Excel's functions read an argument that refers to a cell holding an error as an error of
 * their own (a D-function's field as #VALUE!), where the same error calculated in place passes through.
 * #ERROR!, the engine's refusal of a formula it cannot read, is not one of Excel's error values and stays.
 */

import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";

const REFUSED = "#ERROR!";

/** Whether `value` is the engine's refusal of a formula, #ERROR!, which no Excel rule reads as another value. */
export const isRefusal = (value: CellValue): value is SpreadsheetError => isSpreadsheetErrorValue(value) && value.code === REFUSED;

/** An argument's value as such a function reads it: `readAs` for an error read through a reference,
 *  anything else as it stands. */
export const readThroughReference = (value: CellValue, isReference: boolean, readAs: SpreadsheetError): CellValue =>
  isReference && isSpreadsheetErrorValue(value) && !isRefusal(value) ? readAs : value;
