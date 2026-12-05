/**
 * HYPERLINK(link_location, [friendly_name]). The rule lives in hyperlink-math.ts; this file reads the
 * arguments, the link location first, so its error is the answer even when a friendly name is given.
 */

import { answerArgument, functionRegistry, requiredArg, toString, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { hyperlinkValue } from "./hyperlink-math";

/** The link location as text, a blank cell as "", or its error. */
function linkTextOf(context: FunctionContext, arg: string): string | SpreadsheetError {
  if (context.isBlankReference?.(arg)) return "";
  const value = context.evaluateFormula(arg);
  return isSpreadsheetErrorValue(value) ? value : toString(value);
}

const hyperlinkHandler: FunctionHandler = (args, context) => {
  const linkText = linkTextOf(context, requiredArg(context, args, 0));
  if (isSpreadsheetErrorValue(linkText)) return linkText;
  const friendly = args[1] === undefined ? undefined : answerArgument(context, args[1]);
  if (Array.isArray(friendly)) return friendly;
  return hyperlinkValue(linkText, friendly);
};

functionRegistry.register({
  name: "HYPERLINK",
  handler: hyperlinkHandler,
  minArgs: 1,
  maxArgs: 2,
  description: "Returns the friendly name, or the link location as text, of a link to open",
  examples: ['HYPERLINK("https://example.com", "Example")', 'HYPERLINK("#Sheet2!A1")'],
  category: "Lookup & Reference",
});
