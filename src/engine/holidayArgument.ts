// The holidays of WORKDAY and NETWORKDAYS (and their .INTL forms), from the cells of a range or an
// array. Excel answers #VALUE! for text that is not a date (`abc` in the holiday cell), where a
// blank is no holiday; an error among the cells is the answer before any text is read.

import { parseNumericString } from "./numericCoercion";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "./spreadsheet-errors";
import type { CellValue } from "./types";

/** Reads a holiday written as text: its date, or the error Excel answers for it. */
export type HolidayTextReader = (text: string) => number | SpreadsheetError;

/** One cell's holiday: a number (or numeric text) is that date, other text is read by `readText`,
 *  and a blank or a logical is none. */
function holidayOf(cell: CellValue, readText: HolidayTextReader): number[] | SpreadsheetError {
  if (typeof cell === "number") return Number.isNaN(cell) ? [] : [cell];
  if (typeof cell !== "string" || cell === "") return [];
  const numeric = parseNumericString(cell);
  if (numeric !== null) return [numeric];
  const date = readText(cell);
  return isSpreadsheetErrorValue(date) ? date : [date];
}

/** The holiday dates among `cells`, or the first error among them, else the first text that is no date. */
export function holidayDates(cells: readonly CellValue[], readText: HolidayTextReader): number[] | SpreadsheetError {
  const cellError = cells.find(isSpreadsheetErrorValue);
  if (cellError !== undefined) return cellError;
  const readings = cells.map((cell) => holidayOf(cell, readText));
  return readings.find(isSpreadsheetErrorValue) ?? readings.flatMap((dates) => (isSpreadsheetErrorValue(dates) ? [] : dates));
}

/** Whether a holidays argument that is one value (not a range or an array) is refused, #VALUE!: a logical,
 *  as Excel answers `=WORKDAY(1,5,TRUE)` and a cell holding TRUE, however the logical is produced. */
export const refusesHolidayValue = (value: unknown): boolean => typeof value === "boolean";
