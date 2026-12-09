/**
 * DATEVALUE and TIMEVALUE: a date or a time written as text, as a number. Their argument must be
 * text, as in Excel. A date written as a literal is turned into its serial before a function sees
 * it, so the literal is read as written instead.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { isLoneLiteral, literalText } from "../stringLiterals";
import { dateValueOf, timeValueOf, type DateReading } from "../timeText";

/** The text argument at `index`, or the error it evaluated to; anything but text is #VALUE!. */
export function textArgument(args: string[], context: FunctionContext, index: number): string | SpreadsheetError {
  const written = requiredArg(context, args, index).trim();
  if (isLoneLiteral(written)) return literalText(written);
  const value = context.evaluateFormula(written);
  if (isSpreadsheetErrorValue(value)) return value;
  return typeof value === "string" ? value : VALUE_ERROR;
}

const fromText =
  (read: (text: string, reading: DateReading) => number | null): FunctionHandler =>
  (args, context) => {
    const text = textArgument(args, context, 0);
    if (isSpreadsheetErrorValue(text)) return text;
    const reading = { preferDDMMYYYY: context.preferDDMMYYYY ?? false, currentYear: new Date().getFullYear() };
    return read(text, reading) ?? VALUE_ERROR;
  };

functionRegistry.register({
  name: "DATEVALUE",
  handler: fromText(dateValueOf),
  minArgs: 1,
  maxArgs: 1,
  description: "Converts a date written as text to its serial number",
  examples: ['DATEVALUE("2024-03-15")', "DATEVALUE(A2)"],
  category: "Date & Time",
});

functionRegistry.register({
  name: "TIMEVALUE",
  handler: fromText(timeValueOf),
  minArgs: 1,
  maxArgs: 1,
  description: "Converts a time written as text to the fraction of a day it stands for",
  examples: ['TIMEVALUE("14:30")', 'TIMEVALUE("2:30 PM")'],
  category: "Date & Time",
});
