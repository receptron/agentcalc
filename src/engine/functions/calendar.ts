/**
 * Calendar functions: WEEKDAY, WEEKNUM, ISOWEEKNUM, DAYS, EDATE, EOMONTH, WORKDAY, NETWORKDAYS. The
 * rules live in date-calendar.ts; this file reads the arguments.
 *
 * Arguments are read as Excel reads them: a date written as text (`2025-01`) is
 * that date (dateText.ts), other text is #VALUE!, and an error in an argument is
 * the function's answer.
 */

import { functionRegistry, rawRangeReader, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import {
  addMonths,
  addWorkdays,
  countWorkdays,
  daysBetween,
  endOfMonth,
  isoWeekNumberOf,
  SATURDAY_AND_SUNDAY,
  weekdayOf,
  weekNumberOf,
  type Weekend,
} from "../date-calendar";
import { NETWORKDAYS_WEEKEND_ERROR, weekendOf, WORKDAY_WEEKEND_ERROR } from "../weekendArgument";
import { dateTimeArgument, dayFirst, toScalarNumber } from "../numericCoercion";
import { holidayDates, refusesHolidayValue } from "../holidayArgument";
import type { CellValue } from "../types";
import { readingNow } from "../timeText";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { snappedWhole } from "../digitCount";

type ArgumentReader = (args: string[], context: FunctionContext, index: number) => number | SpreadsheetError;

// A date (`2025-01` as text is that date) and a count or a code (`2025-01` there is #VALUE!).
const dateArg: ArgumentReader = (args, context, index) =>
  dateTimeArgument(context.evaluateFormula(requiredArg(context, args, index)), readingNow(context.preferDDMMYYYY));
const numberArg: ArgumentReader = (args, context, index) => toScalarNumber(context.evaluateFormula(requiredArg(context, args, index)), dayFirst(context));

/** The numbers, or the first error among them. */
const numbersOrError = (values: (number | SpreadsheetError)[]): number[] | SpreadsheetError =>
  values.find(isSpreadsheetErrorValue) ?? values.filter((value): value is number => typeof value === "number");

/** The holiday of a holidays argument that is one value, evaluated once: a logical is refused. */
const oneHoliday = (value: CellValue, context: FunctionContext): number[] | SpreadsheetError =>
  refusesHolidayValue(value) ? VALUE_ERROR : numbersOrError([dateTimeArgument(value, readingNow(context.preferDDMMYYYY))]);

/** The holiday dates in the optional argument at `index`: those of a range or an array
 *  (holidayArgument.ts), or one date. */
function holidaysArg(args: string[], context: FunctionContext, index: number): number[] | SpreadsheetError {
  if (args.length <= index) return [];
  const arg = requiredArg(context, args, index);
  const cells = rawRangeReader(context)(arg);
  if (cells.length === 0) return oneHoliday(context.evaluateFormula(arg), context);
  return holidayDates(cells, (text) => dateTimeArgument(text, readingNow(context.preferDDMMYYYY)));
}

/** A date and an optional return type (1 when left out), read into `rule`. */
const withReturnType =
  (rule: (serial: number, returnType: number) => number | SpreadsheetError): FunctionHandler =>
  (args, context) => {
    const values = numbersOrError([dateArg(args, context, 0), args.length > 1 ? numberArg(args, context, 1) : 1]);
    if (isSpreadsheetErrorValue(values)) return values;
    const [serial = 0, returnType = 1] = values;
    return rule(serial, snappedWhole(returnType));
  };

const isoWeekHandler: FunctionHandler = (args, context) => {
  const serial = dateArg(args, context, 0);
  return isSpreadsheetErrorValue(serial) ? serial : isoWeekNumberOf(serial);
};

const pairHandler =
  (rule: (first: number, second: number) => number | SpreadsheetError, readSecond: ArgumentReader): FunctionHandler =>
  (args, context) => {
    const values = numbersOrError([dateArg(args, context, 0), readSecond(args, context, 1)]);
    if (isSpreadsheetErrorValue(values)) return values;
    const [first = 0, second = 0] = values;
    return rule(first, second);
  };

/** DAYS: an error in either argument answers before either is read as a date (`DAYS("x",1/0)` is #DIV/0!). */
const daysHandler: FunctionHandler = (args, context) => {
  const values = [0, 1].map((index) => context.evaluateFormula(requiredArg(context, args, index)));
  const error = values.find(isSpreadsheetErrorValue);
  if (error !== undefined) return error;
  const dates = numbersOrError(values.map((value) => dateTimeArgument(value, readingNow(context.preferDDMMYYYY))));
  if (isSpreadsheetErrorValue(dates)) return dates;
  const [end = 0, start = 0] = dates;
  return daysBetween(end, start);
};

type WorkdayRule = (first: number, second: number, holidays: number[], weekend: Weekend) => number | SpreadsheetError;

/** The optional weekend argument at `index`: Saturday and Sunday when it is left out. */
const weekendArg = (args: string[], context: FunctionContext, index: number, errorAnswer: SpreadsheetError): Weekend | SpreadsheetError =>
  args.length > index ? weekendOf(context.evaluateFormula(requiredArg(context, args, index)), errorAnswer) : SATURDAY_AND_SUNDAY;

/** A date, a second date or count, perhaps a weekend (the .INTL forms, given the error they answer
 *  for an error as the weekend), then holidays. */
const withHolidays =
  (rule: WorkdayRule, readSecond: ArgumentReader, weekendError?: SpreadsheetError): FunctionHandler =>
  (args, context) => {
    const values = numbersOrError([dateArg(args, context, 0), readSecond(args, context, 1)]);
    if (isSpreadsheetErrorValue(values)) return values;
    const weekend = weekendError === undefined ? SATURDAY_AND_SUNDAY : weekendArg(args, context, 2, weekendError);
    if (isSpreadsheetErrorValue(weekend)) return weekend;
    const holidays = holidaysArg(args, context, weekendError === undefined ? 2 : 3);
    if (isSpreadsheetErrorValue(holidays)) return holidays;
    const [first = 0, second = 0] = values;
    return rule(first, second, holidays, weekend);
  };

const CALENDAR_FUNCTIONS = [
  {
    name: "WEEKDAY",
    handler: withReturnType(weekdayOf),
    minArgs: 1,
    maxArgs: 2,
    description: "Returns the day of the week (1 = Sunday by default)",
    examples: ["WEEKDAY(A2)", "WEEKDAY(A2, 2)"],
  },
  {
    name: "WEEKNUM",
    handler: withReturnType(weekNumberOf),
    minArgs: 1,
    maxArgs: 2,
    description: "Returns the week of the year (week 1 holds 1 January; weeks start on Sunday by default)",
    examples: ["WEEKNUM(A2)", "WEEKNUM(A2, 2)"],
  },
  {
    name: "ISOWEEKNUM",
    handler: isoWeekHandler,
    minArgs: 1,
    maxArgs: 1,
    description: "Returns the ISO 8601 week of the year",
    examples: ["ISOWEEKNUM(A2)"],
  },
  {
    name: "DAYS",
    handler: daysHandler,
    minArgs: 2,
    maxArgs: 2,
    description: "Returns the number of days between two dates",
    examples: ["DAYS(B2, A2)"],
  },
  {
    name: "EDATE",
    handler: pairHandler(addMonths, numberArg),
    minArgs: 2,
    maxArgs: 2,
    description: "Returns the date a number of months before or after a date",
    examples: ["EDATE(A2, 1)"],
  },
  {
    name: "EOMONTH",
    handler: pairHandler(endOfMonth, numberArg),
    minArgs: 2,
    maxArgs: 2,
    description: "Returns the last day of the month a number of months away",
    examples: ["EOMONTH(A2, 0)"],
  },
  {
    name: "WORKDAY",
    handler: withHolidays(addWorkdays, numberArg),
    minArgs: 2,
    maxArgs: 3,
    description: "Returns the date a number of working days away, skipping weekends and holidays",
    examples: ["WORKDAY(A2, 10)", "WORKDAY(A2, 10, H2:H5)"],
  },
  {
    name: "NETWORKDAYS",
    handler: withHolidays(countWorkdays, dateArg),
    minArgs: 2,
    maxArgs: 3,
    description: "Returns the number of working days between two dates, both included",
    examples: ["NETWORKDAYS(A2, B2)", "NETWORKDAYS(A2, B2, H2:H5)"],
  },
  {
    name: "WORKDAY.INTL",
    handler: withHolidays(addWorkdays, numberArg, WORKDAY_WEEKEND_ERROR),
    minArgs: 2,
    maxArgs: 4,
    description: 'Returns the date a number of working days away, with the weekend days chosen (a number, or 7 flags from Monday such as "0000011")',
    examples: ["WORKDAY.INTL(A2, 10, 7)", 'WORKDAY.INTL(A2, 10, "0000110", H2:H5)'],
  },
  {
    name: "NETWORKDAYS.INTL",
    handler: withHolidays(countWorkdays, dateArg, NETWORKDAYS_WEEKEND_ERROR),
    minArgs: 2,
    maxArgs: 4,
    description: "Returns the number of working days between two dates, with the weekend days chosen",
    examples: ["NETWORKDAYS.INTL(A2, B2, 11)", 'NETWORKDAYS.INTL(A2, B2, "0000011", H2:H5)'],
  },
];

CALENDAR_FUNCTIONS.forEach((definition) => functionRegistry.register({ ...definition, category: "Date & Time" }));
