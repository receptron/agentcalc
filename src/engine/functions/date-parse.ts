/**
 * DATEPARSE(text, format): a date or time read with an explicit format code, the code TEXT writes
 * with (datePatternReading.ts), as pandas' `to_datetime(format=...)` reads one. Not in Excel or
 * Google Sheets, whose DATEVALUE reads only the layouts it knows.
 */

import { functionRegistry, requiredArg, toString, valueReadAsText, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { isLoneLiteral, literalText } from "../stringLiterals";
import { compileDatePattern, readWithPattern } from "../datePatternReading";

/** The argument at `index` as text: a number as General writes it (`20240305`), an error as itself. */
function textAt(args: string[], context: FunctionContext, index: number): string | SpreadsheetError {
  const written = requiredArg(context, args, index).trim();
  if (isLoneLiteral(written)) return literalText(written);
  const value = valueReadAsText(written, context);
  return isSpreadsheetErrorValue(value) ? value : toString(value);
}

const dateParseHandler: FunctionHandler = (args, context) => {
  const text = textAt(args, context, 0);
  if (isSpreadsheetErrorValue(text)) return text;
  const format = textAt(args, context, 1);
  if (isSpreadsheetErrorValue(format)) return format;
  const reader = compileDatePattern(format);
  return (reader && readWithPattern(reader, text, new Date().getFullYear())) ?? VALUE_ERROR;
};

functionRegistry.register({
  name: "DATEPARSE",
  handler: dateParseHandler,
  minArgs: 2,
  maxArgs: 2,
  description: "Reads a date or time written as text with an explicit format code (dd.mm.yyyy, yyyymmdd, d mmm yyyy hh:mm AM/PM)",
  examples: ['DATEPARSE("5.3.2024", "d.m.yyyy")', 'DATEPARSE("20240305", "yyyymmdd")'],
  category: "Date & Time",
});
