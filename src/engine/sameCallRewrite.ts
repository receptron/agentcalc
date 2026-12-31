// A call rewritten into the same call ahead of its evaluation: its IF decisions read ahead, its references read, or
// its arrays written over, which the evaluator then evaluates as that call one depth deeper.

import type { ArrayOperand } from "./arrayExpression";
import { referencedOperands } from "./answeredReferences";
import { keepsDrawingArguments } from "./computedRangeReads";
import type { EvaluatorContext } from "./evaluatorContext";
import { conditionsDecidedAhead, withConditionsDecided, type DecisionTests } from "./ifDecisionsAhead";
import { answersAlikeOnce } from "./liftedOnce";
import { overArrayCall } from "./overArrayCalls";
import { carryReadAheadThroughRewrite } from "./readAheadValues";
import { rekeyedCall } from "./rewrittenCallKeys";
import { isUndecidedArgument, type ReaderCell } from "./undecidedReaders";

/** The cell `context` reads from, as an undeciding reader names it. */
export const readerCell = (context: EvaluatorContext): ReaderCell => ({ sheet: context.currentSheet, ...context.currentCell });

const DECISION_TESTS: DecisionTests = { answersAlike: answersAlikeOnce };

/** `call` with the IF conditions `conditionsDecidedAhead` names calculated now, ahead of its lift over `lifted`. */
function withIfDecisionsAhead(call: string, lifted: readonly ArrayOperand[], context: EvaluatorContext): string {
  const spans = isUndecidedArgument(call, readerCell(context)) ? [] : conditionsDecidedAhead(call, lifted, DECISION_TESTS);
  if (spans.length === 0) return call;
  return withConditionsDecided(
    call,
    spans,
    spans.map(({ start, end }) => context.evaluateFormula(call.slice(start, end)) === true),
  );
}

/** A call and what was read of it ahead of its rewrites. */
interface RewrittenCall {
  funcName: string;
  argsStr: string;
  call: string;
  lifted: ArrayOperand[];
  isCellPart: () => boolean;
}

/** `call` rewritten as the same call (its decisions read ahead, its references read, or written over its arrays), with
 *  whether it stands as the cell's own call, or null where none applies. */
export function sameCallRewrite(
  { funcName, argsStr, call, lifted, isCellPart }: RewrittenCall,
  context: EvaluatorContext,
): { formula: string; standing: boolean } | null {
  const decided = lifted.length > 0 ? withIfDecisionsAhead(call, lifted, context) : call;
  const read = decided !== call ? decided : referencedOperands(call, lifted, context);
  if (read !== call) {
    carryReadAheadThroughRewrite(context.currentCell, call, read, rekeyedCall(funcName, argsStr, read));
    return { formula: read, standing: isCellPart() };
  }
  const rewrittenOverArray = lifted.length > 0 ? overArrayCall(funcName, argsStr, call, context) : null;
  return rewrittenOverArray === null ? null : { formula: rewrittenOverArray, standing: isCellPart() && keepsDrawingArguments(argsStr, rewrittenOverArray) };
}
