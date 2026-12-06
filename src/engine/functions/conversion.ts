/**
 * EPOCHTODATE and the TO_ functions, from Google Sheets. TO_DOLLARS, TO_PERCENT, TO_DATE and
 * EPOCHTODATE answer a number that shows in their format (impliedFormat.ts); TO_TEXT writes a number
 * as it shows; each answers anything that is not a number unchanged.
 */

import { functionRegistry, numberArgument, requiredArg, toString, type FunctionContext, type FunctionHandler } from "../registry";
import { isSoleReference } from "../spillCandidate";
import { shownFormatOf } from "../impliedFormat";
import { formatNumber } from "../formatter";
import { isLeftOut } from "./table-args";
import { epochSerial } from "./conversion-math";

const CATEGORY = "Information";
// EPOCHTODATE's unit when it is left out: seconds.
const SECONDS = 1;

/** A TO_ function's argument: a number answers through `convert`, anything else as it is. */
const ifNumber =
  (convert: (value: number, arg: string, context: FunctionContext) => string | number): FunctionHandler =>
  (args, context) => {
    const arg = requiredArg(context, args, 0);
    const value = arg.trim() === "" ? 0 : context.evaluateFormula(arg);
    return typeof value === "number" ? convert(value, arg, context) : value;
  };

const asItIs = (value: number): number => value;

/** The format a referenced cell shows in: its own, or the one its formula carries, or for a cell a
 *  table spilled into, its anchor's (as the display pass shows it); null for none. */
function referencedFormat(ref: string, context: FunctionContext): string | null {
  const preferDDMMYYYY = context.preferDDMMYYYY === true;
  const own = context.cellFormat?.(ref) ?? null;
  if (own !== null && own !== "") return own;
  const formula = context.cellFormula?.(ref) ?? null;
  if (formula !== null) return shownFormatOf(formula.replace(/^=/, ""), preferDDMMYYYY);
  const anchor = context.spillAnchorOf?.(ref) ?? null;
  if (anchor === null) return null;
  return anchor.format ?? (anchor.formula === null ? null : shownFormatOf(anchor.formula.replace(/^=/, ""), preferDDMMYYYY));
}

/** The format a number argument shows in: a reference's (see `referencedFormat`), or the one the
 *  argument's own leading call carries (a date function's included); null for none. */
function shownFormat(arg: string, context: FunctionContext): string | null {
  const text = arg.trim();
  return isSoleReference(text) ? referencedFormat(text, context) : shownFormatOf(text, context.preferDDMMYYYY === true);
}

/** A number as text, as it shows (Google: "existing formatting retained"). */
const textAsShown = (value: number, arg: string, context: FunctionContext): string => {
  const format = shownFormat(arg, context);
  return format === null ? toString(value) : formatNumber(value, format);
};

// EPOCHTODATE(timestamp, [unit])
const epochToDateHandler: FunctionHandler = (args, context) => {
  const timestamp = numberArgument(requiredArg(context, args, 0), context);
  const unit = isLeftOut(args, 1) ? SECONDS : numberArgument(requiredArg(context, args, 1), context);
  return epochSerial(timestamp, unit);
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
  name: "EPOCHTODATE",
  handler: epochToDateHandler,
  minArgs: 1,
  maxArgs: 2,
  description: "Converts a Unix timestamp in seconds (1), milliseconds (2) or microseconds (3) to a date and time in UTC (Google Sheets)",
  examples: ["EPOCHTODATE(1655906710)", "EPOCHTODATE(1655908429662, 2)"],
  category: "Date & Time",
});
