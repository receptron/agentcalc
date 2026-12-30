/**
 * Logical Functions
 */

import { answersTable, blankAwareRangeReader, functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSoleReference } from "../spillCandidate";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { allTrue, anyTrue, directListValues, negated, oddlyTrue } from "../logicalValues";
import { isHeldValueCall } from "./let-lambda";
import { letAnswersOneValue } from "../letCalculation";
import { cellsOf, isCellArray, scalarOf } from "../cellArray";
import { blankElementsAsZero } from "../blankElement";
import { aggregateChosenOf, chainReadingFor, followsToHandingChoice, handsDecidingOperands } from "./chosenArgument";
import { enterReadAheadArgument, leaveReadAheadArgument } from "../readAheadValues";
import { ifOutcome, iferrorOutcome, ifnaOutcome, ifsOutcome } from "../choiceOutcome";
import { choosingHandler } from "./choosingHandler";
import type { CellValue, FormulaValue } from "../types";

const ifHandler = choosingHandler(ifOutcome, true);

const countsInRange = (value: CellValue): boolean => typeof value === "number" || typeof value === "boolean" || isSpreadsheetErrorValue(value);

/** A reference's cells, a blank one as "": one reaching past the sheet without its blank cells there.
 *  getRangeGrid raises #REF! for a sheet that does not exist, where the plain reader finds no cells. */
function referenceValues(reference: string, context: FunctionContext): CellValue[] {
  const sparse = context.getSparseRangeValues?.(reference);
  if (sparse) return [...sparse.values];
  return context.getRangeGrid ? context.getRangeGrid(reference).flat() : blankAwareRangeReader(context)(reference);
}

/** An AND / OR argument's values: a reference's or a table's numbers, logical values and errors (Excel
 *  skips their text and blanks, a single cell's too), or the argument's one value, read directly
 *  (`directListValues`). */
function argValues(arg: string, context: FunctionContext, readsTable: TableReading): CellValue[] {
  const text = arg.trim();
  // A choosing call one value decides reads as what it chooses, written in its place.
  const chosen = aggregateChosenOf(text, context);
  if (chosen?.kind === "argument")
    return followsToHandingChoice(text, chosen.text) ? choiceArgValues(chosen.text, context, readsTable) : argValues(chosen.text, context, readsTable);
  if (chosen?.kind === "value") return directListValues(chosen.value);
  if (isSoleReference(text)) return referenceValues(text, context).filter(countsInRange);
  const readTable = readsTable(context);
  if (!answersTable(text) || !readTable) return directListValues(context.evaluateFormula(text));
  const value = readTable(text);
  // A name bound to one value (`LET(x,"a",AND(x))`, a MAP element), or a LET whose calculation is one
  // value (`AND(LET(x,"a",x))`), is that value, written directly.
  const isOneValue = isHeldValueCall(text) || letAnswersOneValue(text, answersTable);
  if (isOneValue && !isCellArray(value)) return directListValues(scalarOf(blankElementsAsZero(value)));
  return cellsOf(value).filter(countsInRange);
}

/** `argValues` of a choice whose decision may hand its tables on, its deciding and calculating sharing one scope
 *  (readAheadValues.ts). Only such a choice keeps anything there, so other arguments are read without one. */
function choiceArgValues(arg: string, context: FunctionContext, readsTable: TableReading): CellValue[] {
  enterReadAheadArgument(context.currentCell, arg);
  try {
    return argValues(arg, context, readsTable);
  } finally {
    leaveReadAheadArgument();
  }
}

/** How a table argument is read: OR and XOR read a blank element as 0; AND skips it, as Excel records
 *  (`AND(SORT(A1:A3))` with A2 blank is TRUE). */
type TableReading = (context: FunctionContext) => ((formula: string) => FormulaValue) | undefined;

const tableValue: TableReading = (context) => context.evaluateValue;

const tableKeepingBlanks: TableReading = (context) => context.evaluateKeepingBlanks ?? context.evaluateValue;

/** AND / OR over every argument's values; ranges holding no value to read are #VALUE!. */
const overArgValues =
  (combine: (values: CellValue[]) => boolean | SpreadsheetError, readsTable: TableReading = tableValue): FunctionHandler =>
  (args, context) => {
    const values = args.flatMap((arg) => {
      const reading = chainReadingFor(arg, context);
      return handsDecidingOperands(arg) ? choiceArgValues(arg, reading, readsTable) : argValues(arg, reading, readsTable);
    });
    return values.length === 0 ? VALUE_ERROR : combine(values);
  };

const andHandler = overArgValues(allTrue, tableKeepingBlanks);

const orHandler = overArgValues(anyTrue);

// Excel takes up to 254 logical arguments.
const MAX_XOR_ARGS = 254;

const xorHandler = overArgValues(oddlyTrue);

const notHandler: FunctionHandler = (args, context) => negated(context.evaluateFormula(requiredArg(context, args, 0)));

const iferrorHandler = choosingHandler(iferrorOutcome, false, "blank kept");

const ifnaHandler = choosingHandler(ifnaOutcome, false, "blank kept");

const answerIfs = choosingHandler(ifsOutcome, true);

const ifsHandler: FunctionHandler = (args, context) => {
  if (args.length < 2 || args.length % 2 !== 0) {
    throw new Error("IFS requires an even number of arguments (condition-value pairs)");
  }
  return answerIfs(args, context);
};

const trueHandler: FunctionHandler = () => true;

const falseHandler: FunctionHandler = () => false;

// Register all logical functions
functionRegistry.register({
  name: "IF",
  readsTrailingEmpty: true,
  handler: ifHandler,
  minArgs: 2,
  maxArgs: 3,
  description: "Returns one value if a condition is true and another if false",
  examples: ['IF(A1>10, "High", "Low")', "IF(B2>=5, SUM(C1:C10), 0)"],
  category: "Logical",
});

functionRegistry.register({
  name: "AND",
  handler: andHandler,
  minArgs: 1,
  description: "Returns TRUE if all arguments are true",
  examples: ["AND(A1>5, B1<10)", "AND(A1>0, B1>0, C1>0)"],
  category: "Logical",
});

functionRegistry.register({
  name: "OR",
  handler: orHandler,
  minArgs: 1,
  description: "Returns TRUE if any argument is true",
  examples: ["OR(A1>5, B1<10)", "OR(A1>0, B1>0)"],
  category: "Logical",
});

functionRegistry.register({
  name: "XOR",
  handler: xorHandler,
  minArgs: 1,
  maxArgs: MAX_XOR_ARGS,
  description: "Returns TRUE if an odd number of arguments are true",
  examples: ["XOR(A1>5, B1>5)"],
  category: "Logical",
});

functionRegistry.register({
  name: "NOT",
  handler: notHandler,
  minArgs: 1,
  maxArgs: 1,
  description: "Reverses the logical value of its argument",
  examples: ["NOT(A1>5)", "NOT(B1)"],
  category: "Logical",
});

functionRegistry.register({
  name: "IFERROR",
  readsTrailingEmpty: true,
  handler: iferrorHandler,
  minArgs: 2,
  maxArgs: 2,
  description: "Returns a value if expression is an error, otherwise returns the expression",
  examples: ["IFERROR(A1/B1, 0)", 'IFERROR(VLOOKUP(A1, B1:C10, 2), "Not found")'],
  category: "Logical",
});

functionRegistry.register({
  name: "IFNA",
  readsTrailingEmpty: true,
  handler: ifnaHandler,
  minArgs: 2,
  maxArgs: 2,
  description: "Returns a value if expression is #N/A, otherwise returns the expression",
  examples: ['IFNA(A1, "N/A")', "IFNA(MATCH(A1, B1:B10), 0)"],
  category: "Logical",
});

functionRegistry.register({
  name: "IFS",
  readsTrailingEmpty: true,
  handler: ifsHandler,
  minArgs: 2,
  description: "Checks multiple conditions and returns the first true result",
  examples: ['IFS(A1>90, "A", A1>80, "B", A1>70, "C")', 'IFS(B1="Yes", 1, B1="No", 0)'],
  category: "Logical",
});

functionRegistry.register({
  name: "TRUE",
  handler: trueHandler,
  minArgs: 0,
  maxArgs: 0,
  description: "Returns the logical value TRUE",
  examples: ["TRUE()", "IF(A1>0, TRUE(), FALSE())"],
  category: "Logical",
});

functionRegistry.register({
  name: "FALSE",
  handler: falseHandler,
  minArgs: 0,
  maxArgs: 0,
  description: "Returns the logical value FALSE",
  examples: ["FALSE()", "IF(A1>0, TRUE(), FALSE())"],
  category: "Logical",
});
