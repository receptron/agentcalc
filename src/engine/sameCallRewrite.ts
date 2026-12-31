// A call rewritten into the same call ahead of its evaluation: its IF decisions read ahead, its references read, or
// its arrays written over, which the evaluator then evaluates as that call one depth deeper. The reads that may
// calculate other cells run in the evaluator's frame, so a chain of cells costs no more stack.

import type { ArrayOperand } from "./arrayExpression";
import { keepsDrawingArguments } from "./computedRangeReads";
import type { EvaluatorContext } from "./evaluatorContext";
import { conditionsDecidedAhead, withConditionsDecided, type DecisionTests } from "./ifDecisionsAhead";
import { answersAlikeOnce } from "./liftedOnce";
import { carryReadAheadThroughRewrite } from "./readAheadValues";
import { rekeyedCall } from "./rewrittenCallKeys";
import { isUndecidedArgument, type ReaderCell } from "./undecidedReaders";

/** The cell `context` reads from, as an undeciding reader names it. */
export const readerCell = (context: EvaluatorContext): ReaderCell => ({ sheet: context.currentSheet, ...context.currentCell });

const DECISION_TESTS: DecisionTests = { answersAlike: answersAlikeOnce };

/** `call` with the IF conditions `conditionsDecidedAhead` names calculated now, ahead of its lift over `lifted`. */
export function withIfDecisionsAhead(call: string, lifted: readonly ArrayOperand[], context: EvaluatorContext): string {
  const spans = isUndecidedArgument(call, readerCell(context)) ? [] : conditionsDecidedAhead(call, lifted, DECISION_TESTS);
  if (spans.length === 0) return call;
  return withConditionsDecided(
    call,
    spans,
    spans.map(({ start, end }) => context.evaluateFormula(call.slice(start, end)) === true),
  );
}

/** A call and its rewrites, read in the evaluator's own frame: its references read (after its decisions), and its
 *  arrays written over where nothing else was rewritten. */
interface RewrittenCall {
  funcName: string;
  argsStr: string;
  call: string;
  read: string;
  overArray: string | null;
  isCellPart: () => boolean;
}

/** The rewrite of `call` to evaluate as the same call, with whether it stands as the cell's own call, or null where
 *  none applies. */
export function sameCallRewrite(
  { funcName, argsStr, call, read, overArray, isCellPart }: RewrittenCall,
  context: EvaluatorContext,
): { formula: string; standing: boolean } | null {
  if (read !== call) {
    carryReadAheadThroughRewrite(context.currentCell, call, read, rekeyedCall(funcName, argsStr, read));
    return { formula: read, standing: isCellPart() };
  }
  return overArray === null ? null : { formula: overArray, standing: isCellPart() && keepsDrawingArguments(argsStr, overArray) };
}
