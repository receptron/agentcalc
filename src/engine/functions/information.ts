/**
 * Information functions: ISNUMBER, ISTEXT, ISNONTEXT, ISLOGICAL, ISBLANK, ISERROR, ISERR, ISNA,
 * ISEVEN, ISODD, NA, N, T, TYPE and ERROR.TYPE. The answers live in information-math.ts.
 */

import { classifyThrownError } from "../formulaError";
import { isCellArray } from "../cellArray";
import { isBlankElement } from "../blankElement";
import { parseArrayConstant } from "../arrayExpression";
import { functionRegistry, isFunctionValueName, requiredArg, type FunctionContext, type FunctionDefinition, type FunctionHandler } from "../registry";
import { isFunctionValueText } from "../functionValues";
import { isOmittedText } from "../lambdaParameters";
import { committedChoice } from "../committedChoice";
import { sheetNameMatching } from "../sheetNames";
import { takesArgumentCount } from "../functionArity";
import { NA_ERROR, spreadsheetError } from "../spreadsheet-errors";
import type { CellValue, FormulaValue } from "../types";
import {
  asNumberOrZero,
  asTextOrEmpty,
  errorTypeNumber,
  hasParity,
  isAnyError,
  isBlankValue,
  isErrorOtherThanNotAvailable,
  isLogicalValue,
  isNotAvailable,
  isNumberValue,
  isTextValue,
  TYPE_OF_ARRAY,
  typeNumber,
  type InspectedValue,
} from "./information-math";

const CATEGORY = "Information";

/** An argument's value, a table included, a failed calculation as its error value. */
export const caughtValue = (arg: string, context: FunctionContext): FormulaValue => caughtReading(arg, context.evaluateValue ?? context.evaluateFormula);

/** `arg` read by `read`, a failed calculation as its error value. */
function caughtReading(arg: string, read: (formula: string) => FormulaValue): FormulaValue {
  try {
    return read(arg);
  } catch (failure) {
    // An error is what these functions look at, not one to report — any failure, as IFERROR catches.
    return spreadsheetError(classifyThrownError(failure).display);
  }
}

/** How an argument is read: by `read`, and with a one-cell table as a table or as its value. */
interface ArgumentReading {
  read: (formula: string) => FormulaValue;
  oneCellIsTable: boolean;
}

/** An array's blank element is read as a blank cell is (`ISBLANK(INDEX(SORT(A1:A3),3,1))` with A2 blank is
 *  TRUE, as Excel records; ISNUMBER of it FALSE). */
const valueReading = (context: FunctionContext): ArgumentReading => ({
  read: context.evaluateKeepingBlanks ?? context.evaluateValue ?? context.evaluateFormula,
  oneCellIsTable: false,
});

/** How a choice decided by a draw is read: its decider and a value it picks once each, a failure as its error value. */
const choiceReading = (read: (formula: string) => FormulaValue, sheetNames: readonly string[] | undefined) => ({
  isSheet: (name: string): boolean => sheetNames !== undefined && sheetNameMatching(sheetNames, name) !== null,
  takesArguments: (name: string, count: number): boolean => {
    const definition = functionRegistry.get(name);
    return definition !== undefined && takesArgumentCount(definition, count);
  },
  evaluate: (text: string): FormulaValue => caughtReading(text, read),
});

/** The one argument, read without letting an error in it become the answer. */
function inspectedArg(args: string[], context: FunctionContext, { read, oneCellIsTable }: ArgumentReading = valueReading(context)): InspectedValue {
  const arg = requiredArg(context, args, 0).trim();
  // A LAMBDA parameter left out of its call is blank, as Excel's ISBLANK reads it.
  if (isOmittedText(arg) || context.isBlankReference?.(arg) === true) return { kind: "blank" };
  if (isFunctionValueText(arg, isFunctionValueName)) return { kind: "function" };
  const committed = committedChoice(arg, choiceReading(read, context.sheetNames));
  if (committed !== undefined && "cell" in committed) return inspectedArg([committed.cell], context, { read, oneCellIsTable });
  const value = committed === undefined ? caughtReading(arg, read) : committed.value;
  if (!isCellArray(value)) return inspectedCell(value);
  const [only] = value.length === 1 && value[0]?.length === 1 && !oneCellIsTable ? value[0] : [];
  return only === undefined ? { kind: "table" } : inspectedCell(only);
}

/** One value as inspected: an array's blank element, which these functions' read keeps, is blank. */
const inspectedCell = (value: CellValue): InspectedValue => (isBlankElement(value) ? { kind: "blank" } : { kind: "value", value });

/** TYPE: an array is 64 even with one element (`TYPE({1})`, `TYPE(SEQUENCE(1))`), so the argument
 *  is read with a one-cell array kept whole. */
const typeHandler: FunctionHandler = (args, context) => {
  if (parseArrayConstant(requiredArg(context, args, 0).trim()) !== null) return TYPE_OF_ARRAY;
  const reading = context.evaluateTable ? { read: context.evaluateTable, oneCellIsTable: true } : valueReading(context);
  return typeNumber(inspectedArg(args, context, reading));
};

const inspecting =
  (answer: (inspected: InspectedValue, context: FunctionContext) => FormulaValue): FunctionHandler =>
  (args, context) =>
    answer(inspectedArg(args, context), context);

const oneArg = (
  name: string,
  answer: (inspected: InspectedValue, context: FunctionContext) => FormulaValue,
  description: string,
  example: string,
): FunctionDefinition => ({
  name,
  handler: inspecting(answer),
  minArgs: 1,
  maxArgs: 1,
  description,
  examples: [example],
  category: CATEGORY,
});

[
  oneArg("ISNUMBER", isNumberValue, "Returns TRUE if the value is a number", "ISNUMBER(A1)"),
  oneArg("ISTEXT", isTextValue, "Returns TRUE if the value is text", "ISTEXT(A1)"),
  oneArg("ISNONTEXT", (inspected) => !isTextValue(inspected), "Returns TRUE if the value is not text (a blank cell included)", "ISNONTEXT(A1)"),
  oneArg("ISLOGICAL", isLogicalValue, "Returns TRUE if the value is TRUE or FALSE", "ISLOGICAL(A1)"),
  oneArg("ISBLANK", isBlankValue, "Returns TRUE if the reference is to an empty cell", "ISBLANK(A1)"),
  oneArg("ISERROR", isAnyError, "Returns TRUE if the value is any error", "ISERROR(A1/B1)"),
  oneArg("ISERR", isErrorOtherThanNotAvailable, "Returns TRUE if the value is any error other than #N/A", "ISERR(A1/B1)"),
  oneArg("ISNA", isNotAvailable, "Returns TRUE if the value is the #N/A error", 'ISNA(MATCH("x", A1:A9, 0))'),
  oneArg("ISEVEN", (inspected, context) => hasParity(inspected, 0, context), "Returns TRUE if the number is even", "ISEVEN(A1)"),
  oneArg("ISODD", (inspected, context) => hasParity(inspected, 1, context), "Returns TRUE if the number is odd", "ISODD(A1)"),
  oneArg("N", asNumberOrZero, "Returns a number as itself, TRUE as 1, and anything else other than an error as 0", "N(A1)"),
  oneArg("T", asTextOrEmpty, "Returns text as itself, and anything else other than an error as empty text", "T(A1)"),
  {
    ...oneArg(
      "TYPE",
      typeNumber,
      "Returns the type of a value: 1 number, 2 text, 4 logical, 16 error, 64 array, 128 a function (a LAMBDA, or a function's name)",
      "TYPE(A1)",
    ),
    handler: typeHandler,
  },
  oneArg(
    "ERROR.TYPE",
    errorTypeNumber,
    "Returns the number of an error (1 #NULL!, 2 #DIV/0!, 3 #VALUE!, 4 #REF!, 5 #NAME?, 6 #NUM!, 7 #N/A), or #N/A for a value that is not one",
    "ERROR.TYPE(A1)",
  ),
  { name: "NA", handler: () => NA_ERROR, minArgs: 0, maxArgs: 0, description: "Returns the #N/A error value", examples: ["NA()"], category: CATEGORY },
].forEach((definition) => functionRegistry.register(definition));
