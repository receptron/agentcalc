/**
 * How the bond, odd-period and French depreciation functions read their arguments: dates as the
 * date functions read them, truncated, a date that is no date #VALUE!; frequency 1, 2 or 4 and
 * basis 0–4, truncated, else #NUM!; the rest as numbers. The first error among the arguments, in
 * order, is the answer.
 */

import { isExcelDate } from "../dayCount";
import { requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { dateTimeArgument } from "../numericCoercion";
import { readingNow } from "../timeText";
import { numberArg } from "./distribution-args";

export type Answer = number | SpreadsheetError;
export type Values = number[];

const FREQUENCIES = new Set([1, 2, 4]);
const LAST_BASIS = 4;
const DEFAULT_PAR = 1000;

/** How an argument is read: a date, a number, the frequency, an optional basis (0 when left out),
 *  or ACCRINT's par (1000 when left out). */
export type Reading = "date" | "number" | "frequency" | "basis" | "par";

export const isLeftOut = (args: string[], index: number): boolean => (args[index]?.trim() ?? "") === "";

function readDate(args: string[], context: FunctionContext, index: number): Answer {
  const serial = dateTimeArgument(context.evaluateFormula(requiredArg(context, args, index)), readingNow(context.preferDDMMYYYY));
  if (isSpreadsheetErrorValue(serial)) return serial;
  return isExcelDate(serial) ? Math.floor(serial) : VALUE_ERROR;
}

function readWhole(args: string[], context: FunctionContext, index: number, accepts: (value: number) => boolean): Answer {
  const value = numberArg(args, context, index);
  if (isSpreadsheetErrorValue(value)) return value;
  return accepts(Math.trunc(value)) ? Math.trunc(value) : NUM_ERROR;
}

function readOne(args: string[], context: FunctionContext, index: number, reading: Reading): Answer {
  if (reading === "date") return readDate(args, context, index);
  if (reading === "frequency") return readWhole(args, context, index, (value) => FREQUENCIES.has(value));
  if (reading === "basis") return isLeftOut(args, index) ? 0 : readWhole(args, context, index, (value) => value >= 0 && value <= LAST_BASIS);
  if (reading === "par" && isLeftOut(args, index)) return DEFAULT_PAR;
  return numberArg(args, context, index);
}

/** Every argument read in order, or the first error among them (the rest then left unread). */
export function readAll(args: string[], context: FunctionContext, readings: readonly Reading[]): Values | SpreadsheetError {
  return readings.reduce<Values | SpreadsheetError>((read, reading, index) => {
    if (isSpreadsheetErrorValue(read)) return read;
    const value = readOne(args, context, index, reading);
    if (isSpreadsheetErrorValue(value)) return value;
    read.push(value);
    return read;
  }, []);
}

/** A handler reading `readings`, then answering `rule` of the values. */
export const valuesHandler =
  (readings: readonly Reading[], rule: (values: Values, args: string[], context: FunctionContext) => Answer): FunctionHandler =>
  (args, context) => {
    const values = readAll(args, context, readings);
    return isSpreadsheetErrorValue(values) ? values : rule(values, args, context);
  };
