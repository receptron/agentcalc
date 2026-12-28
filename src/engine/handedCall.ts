/**
 * A function call read up to its handler, which `evaluateNamed` calls in its own frame (a chain of cells through calls
 * nests one per call), and what the call answers around the handler's answer or failure.
 */

import { answersChosenArgument, type FunctionContext, type FunctionDefinition } from "./registry";
import { isFormulaError } from "./formulaError";
import { refuseMissingSheetBehind } from "./missingSheetPrecedence";
import { spreadsheetError } from "./spreadsheet-errors";
import { scalarOf } from "./cellArray";
import { answerKeepingOneCell, keepsOneCellAnswer } from "./oneCellTables";
import { holdsTable } from "./functions/let-lambda";
import type { EvaluatorContext } from "./evaluatorContext";
import type { FormulaValue } from "./types";

export interface HandedCall {
  name: string;
  func: FunctionDefinition;
  args: string[];
  handed: FunctionContext;
  failsWhole: (arg: string) => boolean;
  context: EvaluatorContext;
}

/** What the call throws for the handler's `failure`: a missing sheet among its arguments' #REF! ahead of its formula error. */
export function missingSheetAhead(call: Pick<HandedCall, "name" | "args" | "failsWhole">, failure: unknown): unknown {
  if (isFormulaError(failure)) refuseMissingSheetBehind(call.name, call.args, spreadsheetError(failure.display), call.failsWhole);
  return failure;
}

/** The call's answer for the handler's `answer`, or the #REF! of a missing sheet among its arguments when it is an error. */
export function calledAnswer(call: HandedCall, answer: FormulaValue): FormulaValue {
  const { name, func, args, context } = call;
  refuseMissingSheetBehind(name, args, answer, call.failsWhole);
  if (func.spills !== true && !answersChosenArgument(name)) return scalarOf(answer);
  return answerKeepingOneCell(answer, context.keepsOneCellTable === true && keepsOneCellAnswer(name, args, holdsTable));
}
