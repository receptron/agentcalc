/**
 * Registers DATE.RANGE and reads its sheet arguments. The pure frequency and calendar helpers
 * return the ascending column of serials matching pandas.date_range, or a spreadsheet error.
 */

import { namesOneBlankCell } from "../blankReferenceArgument";
import { functionRegistry, rawRangeReader, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { dateTimeArgument, toScalarNumber } from "../numericCoercion";
import { readingNow } from "../timeText";
import { holidayDates } from "../holidayArgument";
import { dateRangeFrequency } from "../dateRangeFrequency";
import { dateRange } from "../dateRangeMath";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";

const FREQUENCY_AT = 3;
const HOLIDAYS_AT = 4;
const missing = (arg: string | undefined, context: FunctionContext): boolean => !arg?.trim() || namesOneBlankCell(arg, context.isBlankReference);

function numeric(value: CellValue | undefined, context: FunctionContext, periods = false): number | SpreadsheetError | undefined {
  if (value === undefined) return undefined;
  if (typeof value === "boolean" || value === "") return VALUE_ERROR;
  return periods ? toScalarNumber(value, context) : dateTimeArgument(value, readingNow(context));
}

function rangeHolidays(arg: string, context: FunctionContext): number[] | SpreadsheetError {
  const cells = rawRangeReader(context)(arg);
  const values = cells.length ? cells : [context.evaluateFormula(arg)];
  if (values.length === 1 && (typeof values[0] === "boolean" || values[0] === "")) return VALUE_ERROR;
  return holidayDates(values, (text) => dateTimeArgument(text, readingNow(context)));
}

const rangeHandler: FunctionHandler = (args, context) => {
  const values = args.slice(0, HOLIDAYS_AT).map((arg) => (missing(arg, context) ? undefined : context.evaluateFormula(arg)));
  const error = values.find(isSpreadsheetErrorValue);
  if (error !== undefined) return error;
  const supplied = !missing(args[HOLIDAYS_AT], context);
  const holidays = supplied ? rangeHolidays(requiredArg(context, args, HOLIDAYS_AT), context) : [];
  if (isSpreadsheetErrorValue(holidays)) return holidays;
  const alias = values[FREQUENCY_AT] ?? "D";
  const freq = typeof alias === "string" ? dateRangeFrequency(alias) : null;
  if (!freq || (supplied && freq.kind !== "business")) return VALUE_ERROR;
  const start = numeric(values[0], context);
  const end = numeric(values[1], context);
  const periods = numeric(values[2], context, true);
  if (isSpreadsheetErrorValue(start)) return start;
  if (isSpreadsheetErrorValue(end)) return end;
  if (isSpreadsheetErrorValue(periods)) return periods;
  const dates = dateRange(start, end, periods, freq, holidays);
  return isSpreadsheetErrorValue(dates) ? dates : dates.map((date) => [date]);
};

functionRegistry.register({
  name: "DATE.RANGE",
  handler: rangeHandler,
  minArgs: 2,
  maxArgs: 5,
  readsTrailingEmpty: true,
  description:
    "Spills a column of dates like pandas.date_range given two of start, end and periods, an optional frequency and optional B holidays (not an Excel function)",
  examples: ['DATE.RANGE(DATE(2026,1,1), DATE(2026,12,31), , "BME")', 'DATE.RANGE(TODAY(), , 12, "2W-FRI")'],
  category: "Date & Time",
  spills: true,
});
