/**
 * The reference a range chain ending at a reference call (rangeChainCallEnds.ts) names, read where its reader reads it
 * rather than ahead: each call end read once, left to right, the first end's failure the whole's so no later end draws
 * after it; the ends then joined on their sheets and the chain bounded as the evaluator bounds it.
 */

import { calledReferenceOf } from "./answeredReferences";
import { draws, drawnEndName, isDrawnRangeChain, rangeChainCallEnds, type ChainEnd } from "./rangeChainCallEnds";
import type { EvaluatorContext } from "./evaluatorContext";
import { withRangeChainsBoundedInEvaluatorForm, withSheetsWrittenInEvaluatorForm } from "./evaluatorFormReading";
import { isFormulaError } from "./formulaError";
import { joinedEnds } from "./heldReferenceResolution";
import { namesMissingSheet } from "./rangeArguments";
import { readsArgumentWhenNeeded } from "./pieceByPieceCalls";
import { readsCellInTurn } from "./rangeChainReadAhead";
import { indexCallReference, resolvedCall } from "./referenceCalls";
import { REF_ERROR, VALUE_ERROR, isSpreadsheetError, isSpreadsheetErrorValue } from "./spreadsheet-errors";
import { parseFunctionArgs } from "./expressionText";
import type { CellValue } from "./types";

const INDEX_NAME = "INDEX";
// INDEX(reference, row, column, area): the area's place among the positions after the reference.
const AREA_PLACE = 2;

/** `value` written as a literal a position reads alike; a blank one reads as 0. */
function literalOf(value: CellValue): string {
  if (typeof value === "number") return String(value);
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (typeof value === "string") return `"${value.replaceAll('"', '""')}"`;
  return isSpreadsheetErrorValue(value) ? value.code : "0";
}

/** The INDEX call `call` with each drawing position written as the value it answers, the draws taken in written order,
 *  when its area draws: INDEX itself reads its area before its row and column. */
function withPositionsDecided(call: string, context: EvaluatorContext): string {
  const open = call.indexOf("(");
  const [reference = "", ...positions] = parseFunctionArgs(call.slice(open + 1, -1));
  // An area that draws nothing is read first as INDEX reads it, failing before any position draws.
  if (!draws(positions[AREA_PLACE] ?? "")) return call;
  const decided = positions.map((position) => (draws(position) ? literalOf(context.evaluateFormula(position)) : position));
  return `${call.slice(0, open + 1)}${[reference, ...decided].join(",")})`;
}

/** The reference the call end `text`, named `name`, answers, or the error code it fails with. */
function callEndReference(text: string, name: string, context: EvaluatorContext): string {
  try {
    if (name === INDEX_NAME) return indexCallReference(withPositionsDecided(text, context), context, "area") ?? VALUE_ERROR.code;
    return resolvedCall(name, text.slice(text.indexOf("(") + 1, -1), context, calledReferenceOf(context));
  } catch (failure) {
    if (isFormulaError(failure)) return failure.display;
    throw failure;
  }
}

/** The reference a drawing call end (`drawnEndName`) of a formula read in turn (`readsCellInTurn`) names, read now,
 *  or its error code; null for any other call. */
export function drawnEndReference(call: string, context: EvaluatorContext): string | null {
  const name = readsCellInTurn(context) ? drawnEndName(call) : null;
  return name === null ? null : callEndReference(call, name, context);
}

/** Each end's reference, read left to right up to the first that fails. */
function endReferences(ends: readonly ChainEnd[], context: EvaluatorContext): string[] {
  return ends.reduce<string[]>((done, { text, call }) => {
    if (done.some(isSpreadsheetError)) return done;
    if (call === null) return [...done, text];
    const reference = callEndReference(text, call, context);
    // An end naming a sheet the workbook lacks fails the chain before a later end draws.
    return [...done, namesMissingSheet(reference, context.sheetNames) ? REF_ERROR.code : reference];
  }, []);
}

/** The reference `arg` names when it is a range chain ending at a reference call, or the error code it fails with; null
 *  for any other argument, which is read as before. */
export function rangeChainReference(arg: string, context: EvaluatorContext): string | null {
  const ends = rangeChainCallEnds(arg);
  if (ends === null) return null;
  // A sheet the workbook lacks fails the reference whatever the draw picks, so nothing is drawn for it.
  if (namesMissingSheet(arg, context.sheetNames)) return REF_ERROR.code;
  const references = endReferences(ends, context);
  const failed = references.find(isSpreadsheetError);
  if (failed !== undefined) return failed;
  const joined = joinedEnds(
    ends.map(({ text }) => text),
    references,
    context.currentSheet ?? null,
  );
  return withRangeChainsBoundedInEvaluatorForm(withSheetsWrittenInEvaluatorForm(joined, context.currentSheet ?? null));
}

/** `args` of the call `name` with each range chain ending at a reference call written as its reference or error code,
 *  read now, left to right, in a cell formula read in turn (`readsCellInTurn`), where no other argument draws; each is
 *  #REF! where an argument names a missing sheet. Any other call's arguments are read as before. */
export function withRangeChainsRead(name: string, args: readonly string[], context: EvaluatorContext): string[] {
  if (!args.some(isDrawnRangeChain) || !readsCellInTurn(context)) return [...args];
  // A sheet the workbook lacks fails the whole call before any argument is read, so nothing is drawn.
  if (args.some((arg) => namesMissingSheet(arg, context.sheetNames))) return args.map((arg) => (rangeChainCallEnds(arg) === null ? arg : REF_ERROR.code));
  return args.map((arg, place) => (readsArgumentWhenNeeded(name, place) ? arg : (rangeChainReference(arg, context) ?? arg)));
}
