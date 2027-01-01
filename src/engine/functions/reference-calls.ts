/**
 * OFFSET, INDIRECT and TRIMRANGE. Their calls are replaced by the reference they name before a formula is
 * evaluated (referenceCalls.ts), so these handlers answer only when a call reaches one directly:
 * with the cells of that reference. Registered so the names are known and a formula holding one is
 * read as one that may spill. AREAS counts the areas of a reference, an OFFSET or INDIRECT call's
 * included.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetError, isSpreadsheetErrorValue, spreadsheetError, VALUE_ERROR } from "../spreadsheet-errors";
import { closingBracket, keptRangeRead, resolvedCall, spilledReference, trimmedReference, trimRangeModes } from "../referenceCalls";
import { argumentReading, readerArgument, referenceNamedBy } from "./chosenArgument";
import { mayNameReference } from "../rangeArguments";
import { evaluatesAlike } from "../answersAlike";
import { areaCount, unionPieces } from "../referenceAreas";
import { stripOuterParens } from "../outerParens";
import { parseFunctionArgs } from "../expressionText";
import { blankedLiterals } from "../percentOperator";
import type { FormulaValue } from "../types";
import { enterReadAheadArgument, enterReadAheadArgumentOf, leaveReadAheadArgument } from "../readAheadValues";

/** The cells a resolved reference names, read as the reference written there reads, or the error it
 *  resolved to. */
function cellsOf(reference: string, context: FunctionContext): FormulaValue {
  if (isSpreadsheetError(reference)) return spreadsheetError(reference);
  if (!reference.includes(":")) return context.getCellValue(reference);
  return context.evaluateValue ? context.evaluateValue(reference) : (context.getRangeGrid?.(reference) ?? context.getCellValue(reference));
}

const referenceHandler =
  (name: string): FunctionHandler =>
  (args, context) =>
    cellsOf(
      resolvedCall(name, args.join(","), context, (base) => referenceNamedBy(base, context)),
      context,
    );

functionRegistry.register({
  name: "OFFSET",
  handler: referenceHandler("OFFSET"),
  spills: true,
  minArgs: 3,
  maxArgs: 5,
  description: "Returns the reference a number of rows and columns from a reference, of a given height and width",
  examples: ["SUM(OFFSET(A1, 1, 0, 3, 1))", "OFFSET(A1, 2, 1)"],
  category: "Lookup & Reference",
});

/** An array TRIMRANGE reads, answered as it is: its values hold no blank to trim. `kept` is the array as its
 *  range was read ahead for its error, if it was. */
function arrayAnswered(args: string[], context: FunctionContext, kept: FormulaValue | undefined): FormulaValue {
  const modes = trimRangeModes(args, context);
  if (isSpreadsheetErrorValue(modes)) return modes;
  return kept ?? (context.evaluateValue ?? context.evaluateFormula)(args[0] ?? "");
}

/** TRIMRANGE's range as the text it trims, or its one value: a range that may answer anew is decided once
 *  (argumentReading); a picked operand that can answer no reference is calculated once, ahead of the modes, as the
 *  range bound by LET is; for any other pick, or a choice left unsettled, the range is read as before. */
function rangeRead(range: string, context: FunctionContext): string | { value: FormulaValue } {
  if (evaluatesAlike(range, (name) => functionRegistry.isBuiltIn(name))) return referenceNamedBy(range, context) ?? range;
  const reading = argumentReading(range, context);
  if (reading === null) return range;
  if (reading.kind === "value") return { value: reading.value };
  if (reading.kind === "reference") return reading.text;
  if (mayAnswerReference(reading.text)) return range;
  return { value: keptRangeRead(context).read(reading.text) };
}

// A pick naming a reference call or a range operator may answer a reference, which TRIMRANGE trims rather than reads.
const mayAnswerReference = (text: string): boolean => mayNameReference(text) || blankedLiterals(text).includes(":");

/** TRIMRANGE: the cells of the reference it trims to, its range followed through IF, CHOOSE and LET; a range decided
 *  to an error is that error, ahead of its modes. */
const trimRangeHandler: FunctionHandler = (args, context) => {
  const [written = "", ...modes] = args;
  const range = readerArgument(written);
  // Out of its brackets, so an INDEX written in them keeps what its reading read for this scope.
  const unbracketed = stripOuterParens(range).trim();
  enterReadAheadArgumentOf(context.currentCell, unbracketed, `TRIMRANGE(${unbracketed})`);
  try {
    const read = rangeRead(range, context);
    if (typeof read !== "string") return isSpreadsheetErrorValue(read.value) ? read.value : arrayAnswered(args, context, read.value);
    const named = [read, ...modes];
    const reading = keptRangeRead(context);
    const reference = trimmedReference(named, context, reading.read);
    return reference === null ? arrayAnswered(named, context, reading.kept()) : cellsOf(reference, context);
  } finally {
    leaveReadAheadArgument();
  }
};

functionRegistry.register({
  name: "TRIMRANGE",
  handler: trimRangeHandler,
  spills: true,
  minArgs: 1,
  maxArgs: 3,
  description: "Returns a range without its empty outer rows and columns: trim_rows and trim_cols 0 none, 1 leading, 2 trailing, 3 both (default)",
  examples: ["TRIMRANGE(A:C)", "SUM(TRIMRANGE(A1:A1000, 2))"],
  category: "Lookup & Reference",
});

/** ANCHORARRAY: the cells its anchor's formula answered into, the anchor followed through IF, CHOOSE and LET;
 *  #VALUE! for an anchor that names no reference. */
const anchorArrayHandler: FunctionHandler = (args, context) => {
  const anchor = requiredArg(context, args, 0);
  return cellsOf(spilledReference(referenceNamedBy(anchor, context) ?? anchor, context), context);
};

functionRegistry.register({
  name: "ANCHORARRAY",
  handler: anchorArrayHandler,
  spills: true,
  minArgs: 1,
  maxArgs: 1,
  description: "Returns the range a cell's formula spills into; written A1# after the cell",
  examples: ["SUM(A1#)", "ANCHORARRAY(A1)"],
  category: "Lookup & Reference",
});

functionRegistry.register({
  name: "INDIRECT",
  handler: referenceHandler("INDIRECT"),
  spills: true,
  minArgs: 1,
  maxArgs: 2,
  description: "Returns the reference written in a text, in A1 or R1C1 style",
  examples: ['INDIRECT("B2")', 'SUM(INDIRECT("A1:A" & B1))'],
  category: "Lookup & Reference",
});

/** The reference an argument names where a function needs the reference itself, or the argument as written. */
export const namedReference = (arg: string, context: FunctionContext): string => referenceNamedBy(arg, context) ?? arg;

/** The reference the first argument names, read by `read` while that argument is the one read ahead; the error it
 *  names instead. */
export function readFirstNamedReference(args: string[], context: FunctionContext, read: (reference: string) => FormulaValue): FormulaValue {
  const written = readerArgument(requiredArg(context, args, 0));
  enterReadAheadArgument(context.currentCell, written);
  try {
    const reference = namedReference(written, context);
    return isSpreadsheetError(reference) ? spreadsheetError(reference) : read(reference);
  } finally {
    leaveReadAheadArgument();
  }
}

const INDEX_CALL = /^INDEX\s*\(/i;

/** INDEX's argument text when `text` is one INDEX call and nothing more, or null. */
function indexCallArguments(text: string): string | null {
  const call = stripOuterParens(text);
  const open = call.indexOf("(");
  const isOneCall = INDEX_CALL.test(call) && closingBracket(blankedLiterals(call), open) === call.length - 1;
  return isOneCall ? call.slice(open + 1, -1) : null;
}

/** An INDEX of a reference names one area: 1, or the error INDEX answers; #VALUE! for an INDEX of an array. */
function indexAreas(text: string, context: FunctionContext): FormulaValue {
  const answer = (context.evaluateValue ?? context.evaluateFormula)(stripOuterParens(text));
  if (isSpreadsheetErrorValue(answer)) return answer;
  const [reference = ""] = parseFunctionArgs(indexCallArguments(text) ?? "");
  return unionPieces(reference) === null ? VALUE_ERROR : 1;
}

/** AREAS(reference): its number of areas; an error the argument is, or #VALUE! for no reference. */
const areasHandler: FunctionHandler = (args, context) =>
  readFirstNamedReference(args, context, (reference) => {
    const count = areaCount(reference);
    if (count !== null) return count;
    if (indexCallArguments(reference) !== null) return indexAreas(reference, context);
    const value = context.evaluateFormula(reference);
    return isSpreadsheetErrorValue(value) ? value : VALUE_ERROR;
  });

functionRegistry.register({
  name: "AREAS",
  handler: areasHandler,
  minArgs: 1,
  maxArgs: 1,
  description: "Returns the number of areas in a reference: 1 for a cell or range, the pieces of a union such as (A1:B2,C3)",
  examples: ["AREAS(A1:B5)", "AREAS((A1:B2,C3,D4:E5))"],
  category: "Lookup & Reference",
});
