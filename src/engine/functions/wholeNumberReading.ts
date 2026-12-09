/**
 * How GCD, LCM and MULTINOMIAL read each value they are given, as Excel's recorded answers show
 * (IronCalc's GCD_LCM.xlsx and MULTINOMIAL.xlsx, saved by Excel): stricter than SUM wherever the
 * value comes from — an argument, a cell of a range or an element of an array.
 */

import type { DateOrder } from "../timeText";

import type { CellValue } from "../types";
import { VALUE_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { numberFromText } from "../numericCoercion";

/** A number as itself, numeric or date text as its number, an error as itself; a logical value or other text is #VALUE!. */
export const wholeNumberReading = (value: CellValue, dateOrder: DateOrder): number | SpreadsheetError => {
  if (isSpreadsheetErrorValue(value)) return value;
  if (typeof value === "number") return value;
  if (typeof value === "string") return numberFromText(value, dateOrder) ?? VALUE_ERROR;
  return VALUE_ERROR;
};

/** The numbers read in argument order, or the first error; nothing read at all is #VALUE!. */
export const wholeNumbersOrError = (values: readonly CellValue[], dateOrder: DateOrder): number[] | SpreadsheetError => {
  if (values.length === 0) return VALUE_ERROR;
  const read = values.map((value) => wholeNumberReading(value, dateOrder));
  return read.find(isSpreadsheetErrorValue) ?? read.filter((value): value is number => typeof value === "number");
};
