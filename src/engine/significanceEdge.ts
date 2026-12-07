/**
 * What Excel's FLOOR and CEILING answer before they round anything: a zero number is 0 whatever the
 * significance, a zero significance is the function's own answer (FLOOR's #DIV/0!, CEILING's 0), a
 * positive number over a negative significance is #NUM!, and so is a quotient past the largest number.
 * Pure: the number, the significance and the zero-significance answer in; undefined when the quotient is
 * to be rounded.
 */

import { NUM_ERROR, type SpreadsheetError } from "./spreadsheet-errors";

export function significanceEdge(value: number, significance: number, byZero: number | SpreadsheetError): number | SpreadsheetError | undefined {
  if (value === 0) return 0;
  if (significance === 0) return byZero;
  if (value > 0 && significance < 0) return NUM_ERROR;
  return Number.isFinite(value / significance) ? undefined : NUM_ERROR;
}
