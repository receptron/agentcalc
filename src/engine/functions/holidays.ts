/**
 * HOLIDAYS(country, first_year, [last_year], [names]): a country's public holidays between two years,
 * spilled as a column of dates (WORKDAY's and NETWORKDAYS' holidays argument as it stands), or dates and
 * names. Not an Excel or Google Sheets function. The rules live in holiday-calendars-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray } from "../types";
import { holidayCalendarOf, holidaysBetween, type HolidayCalendar } from "./holiday-calendars-math";
import { booleanArg, numberArg, optionalNumberArg, valueOrError } from "./table-args";

const FIRST_YEAR_AT = 1;
const LAST_YEAR_AT = 2;
const NAMES_AT = 3;

/** The calendar of the code in the first argument: #VALUE! for anything but a known code. */
function calendarArg(args: string[], context: FunctionContext): HolidayCalendar | SpreadsheetError {
  const code = valueOrError(args[0] ?? "", context);
  if (isSpreadsheetErrorValue(code)) return code;
  return (typeof code === "string" ? holidayCalendarOf(code) : null) ?? VALUE_ERROR;
}

/** The first and last years, truncated as DATE reads a year; the last is the first when left out. */
function yearsArg(args: string[], context: FunctionContext): [number, number] | SpreadsheetError {
  const first = numberArg(args, context, FIRST_YEAR_AT);
  if (isSpreadsheetErrorValue(first)) return first;
  const last = optionalNumberArg(args, context, LAST_YEAR_AT, first);
  return isSpreadsheetErrorValue(last) ? last : [Math.trunc(first), Math.trunc(last)];
}

const holidaysHandler: FunctionHandler = (args, context) => {
  const calendar = calendarArg(args, context);
  if (isSpreadsheetErrorValue(calendar)) return calendar;
  const years = yearsArg(args, context);
  if (isSpreadsheetErrorValue(years)) return years;
  const withNames = booleanArg(args, context, NAMES_AT);
  if (isSpreadsheetErrorValue(withNames)) return withNames;
  const rows = holidaysBetween(calendar, years[0], years[1]);
  if (rows === null) return NUM_ERROR;
  const table: CellArray = rows.map(({ serial, name }) => (withNames ? [serial, name] : [serial]));
  return table;
};

functionRegistry.register({
  name: "HOLIDAYS",
  handler: holidaysHandler,
  minArgs: 2,
  maxArgs: 4,
  description:
    'A country\'s public holidays from first_year to last_year (1980–2050), as the holidays package lists them: "JP", "US" (federal) or a state or territory as "US-CA" (California to 2035), "GB", or "GB-ENG", "GB-NIR", "GB-SCT", "GB-WLS"; a column of dates, or dates and names with names TRUE; spills (not an Excel function)',
  examples: [
    'HOLIDAYS("JP", 2026)',
    'WORKDAY(A2, 10, HOLIDAYS("JP", 2026, 2027))',
    'HOLIDAYS("GB-SCT", 2026, 2026, TRUE)',
    'NETWORKDAYS(A2, B2, HOLIDAYS("US-TX", 2026))',
  ],
  category: "Date & Time",
  spills: true,
});
