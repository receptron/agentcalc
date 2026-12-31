/**
 * A function call read up to its handler, which `evaluateNamed` calls in its own frame (a chain of cells through calls
 * nests one per call), and what the call answers around the handler's answer or failure.
 */

import { answersChosenArgument, decidingArgumentPlaces, liftsArgumentAt, type FunctionContext, type FunctionDefinition } from "./registry";
import { isFormulaError } from "./formulaError";
import { refuseMissingSheetBehind } from "./missingSheetPrecedence";
import { isSpreadsheetErrorValue, spreadsheetError } from "./spreadsheet-errors";
import { isCellArray, normalizedValue, scalarOf } from "./cellArray";
import { answerKeepingOneCell, keepsOneCellAnswer } from "./oneCellTables";
import { holdsTable } from "./functions/let-lambda";
import { noteOneCellLift, notedIf } from "./oneCellLiftNotes";
import type { InheritingArguments } from "./oneCellLiftNotes";
import { firstCellHeld, permitsOneCellLift, type LiftReading } from "./oneCellLiftPermitted";
import type { EvaluatorContext } from "./evaluatorContext";
import type { FormulaValue } from "./types";

export interface HandedCall {
  name: string;
  func: FunctionDefinition;
  args: string[];
  handed: FunctionContext;
  failsWhole: (arg: string) => boolean;
  context: EvaluatorContext;
  /** Lifted over a one-cell array (arrayEvaluation.ts `CallOverArrays`): the call answers its answer's first cell. */
  firstCellOnly?: boolean;
}

/** What the call throws for the handler's `failure`: a missing sheet among its arguments' #REF! ahead of its formula error. */
export function missingSheetAhead(call: Pick<HandedCall, "name" | "args" | "failsWhole">, failure: unknown): unknown {
  if (isFormulaError(failure)) refuseMissingSheetBehind(call.name, call.args, spreadsheetError(failure.display), call.failsWhole);
  return failure;
}

// These answer their argument's shape, which its first cell alone would change.
const READS_ARGUMENT_SHAPE: ReadonlySet<string> = new Set(["ROWS", "COLUMNS"]);

/** How `call`'s handler reads a one-cell lift in its arguments: as its first cell where it answers one value whatever
 *  they are ("holds"); as its own reader does where it takes every argument as one value, or is a LET, whose
 *  calculation is its answer ("inherits"); else whole, as one that spills, answers a chosen argument or reads a shape. */
export function argumentLiftReading(call: Pick<HandedCall, "name" | "func" | "args">): LiftReading {
  if (call.name === "LET" || call.args.every((_, position) => liftsArgumentAt(call.name, position))) return "inherits";
  return call.func.spills !== true && !answersChosenArgument(call.name) && !READS_ARGUMENT_SHAPE.has(call.name) ? "holds" : "refuses";
}

/** The arguments `call` reads as one value (a choice's decision, a place it lifts over), which inherit its reader's way
 *  of reading a lift while its other arguments pass theirs on whole; none where there are none. */
export function inheritingArgumentsOf(call: Pick<HandedCall, "name" | "args">): InheritingArguments | undefined {
  const deciding = answersChosenArgument(call.name) ? decidingArgumentPlaces(call.name, call.args.length) : [];
  const places = call.args.flatMap((_, place) => (deciding.includes(place) || liftsArgumentAt(call.name, place) ? [place] : []));
  if (places.length === 0) return undefined;
  return { texts: new Set(places.map((place) => call.args[place]?.trim() ?? "")), holds: firstCellHeld() };
}

/** The call's answer for the handler's `answer`, or the #REF! of a missing sheet among its arguments when it is an error. */
export function calledAnswer(call: HandedCall, handlerAnswer: FormulaValue): FormulaValue {
  const { name, func, args, context } = call;
  if (call.firstCellOnly === true && firstCellHeld() && !isSpreadsheetErrorValue(firstCellOf(handlerAnswer))) return firstCellKept(call, handlerAnswer);
  const answer = handlerAnswer;
  refuseMissingSheetBehind(name, args, answer, call.failsWhole);
  if (func.spills !== true && !answersChosenArgument(name)) return scalarOf(answer);
  const keeps = keepsOneCellAnswer(name, args, holdsTable);
  return notedIf(keeps && isOneCellTable(answer) && permitsOneCellLift(), answerKeepingOneCell(answer, context.keepsOneCellTable === true && keeps));
}

/** Whether `answer` is a one-cell table of a value, an array in Excel; a one-cell error is no array. */
const isOneCellTable = (answer: FormulaValue): boolean =>
  isCellArray(answer) && answer.length === 1 && answer[0]?.length === 1 && !isSpreadsheetErrorValue(normalizedValue(answer));

// A lift whose first cell fails is answered as before: whether a reader takes that error as an array is not settled here.
const firstCellOf = (answer: FormulaValue): FormulaValue => (isCellArray(answer) ? (answer[0]?.[0] ?? "") : scalarOf(answer));

/** A call lifted over a one-cell array answers its answer's first cell, noted for an operand reading it (oneCellLiftNotes.ts). */
function firstCellKept(call: HandedCall, handlerAnswer: FormulaValue): FormulaValue {
  const first = firstCellOf(handlerAnswer);
  refuseMissingSheetBehind(call.name, call.args, first, call.failsWhole);
  noteOneCellLift();
  return first;
}
