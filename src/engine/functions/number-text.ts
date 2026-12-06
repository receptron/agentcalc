/**
 * FIXED, DOLLAR and NUMBERVALUE. The rules live in numberText.ts; this file reads the arguments:
 * numbers (an error is the answer, text that is no number #VALUE!), FIXED's no_commas flag, and
 * NUMBERVALUE's text and separators.
 */

import { dollarText, fixedText, numberValueOf } from "../numberText";
import { withinFormattedTextLength } from "../formattedTextLength";
import { functionRegistry, requiredArg, toString, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { booleanArg, numberArg } from "./distribution-args";
import { valueTextNumber } from "./text";

const DEFAULT_DECIMALS = 2;
const TEXT = "Text";

/** The decimals argument, 2 when left out. */
const decimalsArg = (args: string[], context: FunctionContext): number | SpreadsheetError =>
  args.length > 1 && (args[1]?.trim() ?? "") !== "" ? numberArg(args, context, 1) : DEFAULT_DECIMALS;

/** A text argument, perhaps left out: its error, or its text. */
const textArg = (args: string[], context: FunctionContext, index: number, fallback: string): string | SpreadsheetError => {
  if (index >= args.length) return fallback;
  const value = context.evaluateFormula(requiredArg(context, args, index));
  return isSpreadsheetErrorValue(value) ? value : toString(value);
};

const fixedHandler: FunctionHandler = (args, context) => {
  const number = numberArg(args, context, 0);
  if (isSpreadsheetErrorValue(number)) return number;
  const decimals = decimalsArg(args, context);
  if (isSpreadsheetErrorValue(decimals)) return decimals;
  const noCommas = args.length > 2 ? booleanArg(args, context, 2) : false;
  return isSpreadsheetErrorValue(noCommas) ? noCommas : withinFormattedTextLength(fixedText(number, decimals, noCommas));
};

const dollarHandler: FunctionHandler = (args, context) => {
  const number = numberArg(args, context, 0);
  if (isSpreadsheetErrorValue(number)) return number;
  const decimals = decimalsArg(args, context);
  return isSpreadsheetErrorValue(decimals) ? decimals : withinFormattedTextLength(dollarText(number, decimals));
};

/** NUMBERVALUE's group separator when it is left out: `.` beside a decimal `,`, else `,`. */
const defaultGroup = (decimal: string): string => (decimal.charAt(0) === "," ? "." : ",");

const numberValueHandler: FunctionHandler = (args, context) => {
  const [text, decimal] = [textArg(args, context, 0, ""), textArg(args, context, 1, ".")];
  if (isSpreadsheetErrorValue(text)) return text;
  if (isSpreadsheetErrorValue(decimal)) return decimal;
  const group = textArg(args, context, 2, defaultGroup(decimal));
  if (isSpreadsheetErrorValue(group)) return group;
  return numberValueOf(text, decimal, group, (rest) => {
    const value = valueTextNumber(rest, context);
    return isSpreadsheetErrorValue(value) ? null : value;
  });
};

functionRegistry.register({
  name: "FIXED",
  handler: fixedHandler,
  minArgs: 1,
  maxArgs: 3,
  description: "Rounds a number to a number of decimals and returns it as text, with thousands commas unless no_commas is TRUE",
  examples: ["FIXED(1234.567, 1)", "FIXED(1234.567, -1, TRUE)"],
  category: TEXT,
});

functionRegistry.register({
  name: "DOLLAR",
  handler: dollarHandler,
  minArgs: 1,
  maxArgs: 2,
  description: "Returns a number as currency text, rounded to a number of decimals",
  examples: ["DOLLAR(1234.567)", "DOLLAR(-1234.567, -2)"],
  category: TEXT,
});

functionRegistry.register({
  name: "NUMBERVALUE",
  handler: numberValueHandler,
  minArgs: 1,
  maxArgs: 3,
  description: "Converts text to a number with the given decimal and group separators",
  examples: ['NUMBERVALUE("2.500,27", ",", ".")', 'NUMBERVALUE("3.5%")'],
  category: TEXT,
});
