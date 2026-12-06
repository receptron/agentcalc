/**
 * DAYS360 and YEARFRAC. The day-count rules live in dayCount.ts; this file reads the arguments,
 * dates as the other date functions read them (a date written as text is that date).
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { dateTimeArgument } from "../numericCoercion";
import { readingNow } from "../timeText";
import { days360, isExcelDate, yearFraction } from "../dayCount";
import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { booleanArg, numberArg } from "./distribution-args";

const dateArg = (args: string[], context: FunctionContext, index: number): number | SpreadsheetError =>
  dateTimeArgument(context.evaluateFormula(requiredArg(context, args, index)), readingNow(context.preferDDMMYYYY));

/** The two dates, or the first error among them. */
function datePair(args: string[], context: FunctionContext): [number, number] | SpreadsheetError {
  const start = dateArg(args, context, 0);
  if (isSpreadsheetErrorValue(start)) return start;
  const end = dateArg(args, context, 1);
  return isSpreadsheetErrorValue(end) ? end : [start, end];
}

const days360Handler: FunctionHandler = (args, context) => {
  const dates = datePair(args, context);
  if (isSpreadsheetErrorValue(dates)) return dates;
  const european = args.length > 2 ? booleanArg(args, context, 2) : false;
  if (isSpreadsheetErrorValue(european)) return european;
  const [start, end] = dates;
  return isExcelDate(start) && isExcelDate(end) ? days360(start, end, european) : NUM_ERROR;
};

const yearFracHandler: FunctionHandler = (args, context) => {
  const dates = datePair(args, context);
  if (isSpreadsheetErrorValue(dates)) return dates;
  const basis = args.length > 2 ? numberArg(args, context, 2) : 0;
  if (isSpreadsheetErrorValue(basis)) return basis;
  const [start, end] = dates;
  return yearFraction(start, end, basis);
};

functionRegistry.register({
  name: "DAYS360",
  handler: days360Handler,
  minArgs: 2,
  maxArgs: 3,
  description: "Returns the days between two dates on a 360-day year (US method, or European with TRUE)",
  examples: ["DAYS360(A2, B2)", "DAYS360(A2, B2, TRUE)"],
  category: "Date & Time",
});

functionRegistry.register({
  name: "YEARFRAC",
  handler: yearFracHandler,
  minArgs: 2,
  maxArgs: 3,
  description: "Returns the years between two dates as a fraction (basis 0 US 30/360, 1 actual/actual, 2 actual/360, 3 actual/365, 4 European 30/360)",
  examples: ["YEARFRAC(A2, B2)", "YEARFRAC(A2, B2, 1)"],
  category: "Date & Time",
});
