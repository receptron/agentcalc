/**
 * EPOCHTODATE and the TO_ functions, from Google Sheets. TO_DOLLARS, TO_PERCENT, TO_DATE and
 * EPOCHTODATE answer a number that shows in their format (impliedFormat.ts); TO_TEXT writes a number
 * as it shows; each answers anything that is not a number unchanged. Excel's FORMATNUMBER answers a
 * number that shows in the format it is given (preferredFormats.ts).
 */

import { functionRegistry, numberArgument, requiredArg, toString, type FunctionContext, type FunctionHandler } from "../registry";
import { isSoleReference } from "../spillCandidate";
import { shownFormatOf } from "../impliedFormat";
import { formatNumber } from "../formatter";
import { isLeftOut } from "./table-args";
import { epochSerial } from "./conversion-math";
import { textArg } from "./text";
import { VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { chosenSectionMixes } from "../mixedFormatCode";
import { withSystemDateTime } from "../systemDateTimeTag";
import { refusesFormatCode } from "../formatCodeRefusal";
import { withoutFills } from "../textFill";

const CATEGORY = "Information";
// EPOCHTODATE's unit when it is left out: seconds.
const SECONDS = 1;

/** A TO_ function's argument: a number answers through `convert`, anything else as it is. */
const ifNumber =
  (convert: (value: number, arg: string, context: FunctionContext) => string | number | SpreadsheetError): FunctionHandler =>
  (args, context) => {
    const arg = requiredArg(context, args, 0);
    const value = arg.trim() === "" ? 0 : context.evaluateFormula(arg);
    return typeof value === "number" ? convert(value, arg, context) : value;
  };

const asItIs = (value: number): number => value;

/** The format a number argument shows in: a reference's, as the display pass shows that cell, or
 *  the one the argument's own leading call carries (a date function's included); null for none. */
export function shownFormat(value: number, arg: string, context: FunctionContext): string | null {
  const text = arg.trim();
  return isSoleReference(text) ? (context.shownFormatAt?.(text, value) ?? null) : shownFormatOf(text, context.preferDDMMYYYY === true, value);
}

/** A number as text, as it shows (Google: "existing formatting retained"). */
const textAsShown = (value: number, arg: string, context: FunctionContext): string => {
  const format = shownFormat(value, arg, context);
  return format === null ? toString(value) : formatNumber(value, format);
};

// EPOCHTODATE(timestamp, [unit])
const epochToDateHandler: FunctionHandler = (args, context) => {
  const timestamp = numberArgument(requiredArg(context, args, 0), context);
  const unit = isLeftOut(args, 1) ? SECONDS : numberArgument(requiredArg(context, args, 1), context);
  return epochSerial(timestamp, unit);
};

/** Whether TEXT refuses a format code whatever it formats, so FORMATNUMBER refuses it too: one Excel cannot read. */
const isUnreadableFormat = (format: string): boolean => {
  const code = withoutFills(format);
  return code === null || refusesFormatCode(code);
};

/** Whether TEXT refuses the section a readable code chooses for this number (date parts mixed with digits). */
const refusesNumberSection = (value: number, format: string): boolean => {
  const code = withoutFills(format) ?? "";
  return code !== "" && chosenSectionMixes(value, withSystemDateTime(code));
};

// FORMATNUMBER(value, [number_format]): the number unchanged, the format attached to its cell; none when left out.
const formatNumberHandler: FunctionHandler = (args, context) => {
  const format = isLeftOut(args, 1) ? null : textArg(context, args, 1);
  if (format !== null && isUnreadableFormat(format)) return VALUE_ERROR;
  const attached = (value: number): number | SpreadsheetError => {
    if (format !== null && refusesNumberSection(value, format)) return VALUE_ERROR;
    context.attachFormat?.(format);
    return value;
  };
  return ifNumber(attached)(args, context);
};

const CONVERSIONS: readonly [string, FunctionHandler, string, string][] = [
  ["TO_DOLLARS", ifNumber(asItIs), "Shows a number as dollars, $#,##0.00; other values unchanged (Google Sheets)", "TO_DOLLARS(40826.43)"],
  ["TO_PERCENT", ifNumber(asItIs), "Shows a number as a percentage, 0.00%; other values unchanged (Google Sheets)", "TO_PERCENT(0.40826)"],
  ["TO_DATE", ifNumber(asItIs), "Shows a number as the date it is the serial of; other values unchanged (Google Sheets)", "TO_DATE(25405)"],
  ["TO_PURE_NUMBER", ifNumber(asItIs), "Answers a number with no format, a date or percentage as its plain number (Google Sheets)", "TO_PURE_NUMBER(A2)"],
  ["TO_TEXT", ifNumber(textAsShown), "Answers a number as the text it shows as, its format kept; other values unchanged (Google Sheets)", "TO_TEXT(A2)"],
];

CONVERSIONS.forEach(([name, handler, description, example]) =>
  functionRegistry.register({ name, handler, minArgs: 1, maxArgs: 1, description, examples: [example], category: CATEGORY }),
);

functionRegistry.register({
  name: "FORMATNUMBER",
  handler: formatNumberHandler,
  minArgs: 1,
  maxArgs: 2,
  description: "Answers a number unchanged, shown in the format given where its cell has none of its own; other values unchanged (Excel)",
  examples: ['FORMATNUMBER(1234.5, "$#,##0.00")', "FORMATNUMBER(B2, B3)"],
  category: "Text",
});

functionRegistry.register({
  name: "EPOCHTODATE",
  handler: epochToDateHandler,
  minArgs: 1,
  maxArgs: 2,
  description: "Converts a Unix timestamp in seconds (1), milliseconds (2) or microseconds (3) to a date and time in UTC (Google Sheets)",
  examples: ["EPOCHTODATE(1655906710)", "EPOCHTODATE(1655908429662, 2)"],
  category: "Date & Time",
});
