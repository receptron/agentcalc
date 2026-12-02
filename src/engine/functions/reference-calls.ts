/**
 * OFFSET and INDIRECT. Their calls are replaced by the reference they name before a formula is
 * evaluated (referenceCalls.ts), so these handlers answer only when a call reaches one directly:
 * with the cells of that reference. Registered so the names are known and a formula holding one is
 * read as one that may spill. AREAS counts the areas of a reference, an OFFSET or INDIRECT call's
 * included.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetError, isSpreadsheetErrorValue, spreadsheetError, VALUE_ERROR } from "../spreadsheet-errors";
import { closingBracket, indexCallReference, resolvedCall } from "../referenceCalls";
import { referenceThrough } from "../referenceThroughChoice";
import { chosenOf } from "./chosenArgument";
import { areaCount, unionPieces } from "../referenceAreas";
import { stripOuterParens } from "../condition";
import { parseFunctionArgs } from "../expressionText";
import { blankedLiterals } from "../percentOperator";
import type { FormulaValue } from "../types";

/** The cells a resolved reference names, or the error it resolved to. */
function cellsOf(reference: string, context: FunctionContext): FormulaValue {
  if (isSpreadsheetError(reference)) return spreadsheetError(reference);
  return reference.includes(":") && context.getRangeGrid ? context.getRangeGrid(reference) : context.getCellValue(reference);
}

const referenceHandler =
  (name: string): FunctionHandler =>
  (args, context) =>
    cellsOf(resolvedCall(name, args.join(","), context), context);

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

const REFERENCE_CALL = /^\s*(OFFSET|INDIRECT)\s*\((.*)\)\s*$/is;

/** The reference an OFFSET, INDIRECT or INDEX call `text` names, or its error code; null for other text. */
function calledReference(text: string, context: FunctionContext): string | null {
  const [, name, argumentText] = REFERENCE_CALL.exec(text) ?? [];
  if (name !== undefined && argumentText !== undefined) return resolvedCall(name, argumentText, context);
  return indexCallReference(text, context);
}

/** The argument a choosing call `text` answers with, as written, when one value decides it. */
function chosenText(text: string, context: FunctionContext): string | null {
  const chosen = chosenOf(text, context);
  return chosen?.kind === "argument" ? chosen.text : null;
}

/** The reference an argument names where a function needs the reference itself: through an OFFSET,
 *  INDIRECT or INDEX call left unresolved (inside an IF), and through the argument a choosing call or
 *  LET answers with (`ROW(IF(c,A5))`). Any other argument as written. */
export function namedReference(arg: string, context: FunctionContext): string {
  const steps = { resolved: (text: string) => calledReference(text, context), chosen: (text: string) => chosenText(text, context) };
  return referenceThrough(arg, steps) ?? arg;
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
const areasHandler: FunctionHandler = (args, context) => {
  const reference = namedReference(requiredArg(context, args, 0), context);
  if (isSpreadsheetError(reference)) return spreadsheetError(reference);
  const count = areaCount(reference);
  if (count !== null) return count;
  if (indexCallArguments(reference) !== null) return indexAreas(reference, context);
  const value = context.evaluateFormula(reference);
  return isSpreadsheetErrorValue(value) ? value : VALUE_ERROR;
};

functionRegistry.register({
  name: "AREAS",
  handler: areasHandler,
  minArgs: 1,
  maxArgs: 1,
  description: "Returns the number of areas in a reference: 1 for a cell or range, the pieces of a union such as (A1:B2,C3)",
  examples: ["AREAS(A1:B5)", "AREAS((A1:B2,C3,D4:E5))"],
  category: "Lookup & Reference",
});
