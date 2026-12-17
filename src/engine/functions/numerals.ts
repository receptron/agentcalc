/**
 * ROMAN, ARABIC, BASE and DECIMAL.
 */

import {
  functionRegistry,
  numberArgument,
  requiredArg,
  toString,
  valueReadAsText,
  type FunctionContext,
  type FunctionDefinition,
  type FunctionHandler,
} from "../registry";
import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { propagatedError } from "../formulaError";
import { calculatingOnce } from "../calculatedOnce";
import { arabicValue, baseText, decimalValue, romanText } from "./numeral-math";

const CLASSIC_FORM = 0;
const MOST_CONCISE_FORM = 4;

/** ROMAN's form: TRUE is the classic form and FALSE the most concise, as Excel reads them; any
 *  other value is read as a number. Left out or written empty, the classic form. */
function romanForm(arg: string | undefined, context: FunctionContext): number {
  if (arg === undefined || arg.trim() === "") return CLASSIC_FORM;
  const once = calculatingOnce(context, arg);
  const value = once.evaluateFormula(arg);
  if (typeof value === "boolean") return value ? CLASSIC_FORM : MOST_CONCISE_FORM;
  return numberArgument(arg, once);
}

/** An argument read as text: an error is the answer, anything else its text. */
function textArgument(arg: string, context: FunctionContext): string {
  const value = valueReadAsText(arg, context);
  if (isSpreadsheetErrorValue(value)) throw propagatedError(value.code);
  return toString(value);
}

const romanHandler: FunctionHandler = (args, context) => romanText(numberArgument(requiredArg(context, args, 0), context), romanForm(args[1], context));

const arabicHandler: FunctionHandler = (args, context) => arabicValue(textArgument(requiredArg(context, args, 0), context));

const baseHandler: FunctionHandler = (args, context) => {
  const minLength = args[2] === undefined || args[2].trim() === "" ? 0 : numberArgument(args[2], context);
  return baseText(numberArgument(requiredArg(context, args, 0), context), numberArgument(requiredArg(context, args, 1), context), minLength);
};

const decimalHandler: FunctionHandler = (args, context) =>
  decimalValue(textArgument(requiredArg(context, args, 0), context), numberArgument(requiredArg(context, args, 1), context));

const DEFINITIONS: FunctionDefinition[] = [
  {
    name: "ROMAN",
    handler: romanHandler,
    minArgs: 1,
    maxArgs: 2,
    description: "Writes a number from 0 to 3999 as a Roman numeral, in a form from classic (0) to most concise (4)",
    examples: ["ROMAN(499)", "ROMAN(499, 4)"],
  },
  { name: "ARABIC", handler: arabicHandler, minArgs: 1, maxArgs: 1, description: "Reads a Roman numeral as a number", examples: ['ARABIC("LVII")'] },
  {
    name: "BASE",
    handler: baseHandler,
    minArgs: 2,
    maxArgs: 3,
    description: "Writes a number in a radix from 2 to 36, padded to a minimum length",
    examples: ["BASE(7, 2)", "BASE(15, 2, 10)"],
  },
  {
    name: "DECIMAL",
    handler: decimalHandler,
    minArgs: 2,
    maxArgs: 2,
    description: "Reads text written in a radix from 2 to 36 as a number",
    examples: ['DECIMAL("FF", 16)'],
  },
];

DEFINITIONS.forEach((definition) => functionRegistry.register({ ...definition, category: "Mathematical" }));
