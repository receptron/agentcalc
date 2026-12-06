/**
 * Excel's regression functions (LINEST, LOGEST, TREND, GROWTH) do not pass an error value through: an
 * error in an argument is a value that is not a number or a flag, so the answer is #VALUE!. #ERROR!,
 * the engine's refusal of a formula it cannot read, is not one of Excel's error values and stays.
 */

import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";

const REFUSED = "#ERROR!";

/** An argument as these functions read it: its value, or #VALUE! for an error value it read as. */
export const asRegressionFailure = <T>(read: T | SpreadsheetError): T | SpreadsheetError =>
  isSpreadsheetErrorValue(read) && read.code !== REFUSED ? VALUE_ERROR : read;
