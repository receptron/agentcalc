/**
 * The catcher reading liftDrawHold.ts permits: the lift's reads noted as the call's operand keeper is handed them, and
 * the call read again with each value the lift read held in its operand's place, as a LET holds a bound value.
 */

import type { KeepOperand, OperandRead } from "./arrayEvaluation";
import type { ArrayOperand } from "./arrayExpression";
import type { EvaluatorContext } from "./evaluatorContext";
import { withHoldingScope } from "./functions/let-lambda";
import { heldLiftDraws, withLiftDrawsHeld, type LiftRead } from "./liftDrawHold";
import { carryReadAheadThroughRewrite } from "./readAheadValues";
import { rekeyedCall } from "./rewrittenCallKeys";
import type { FormulaValue } from "./types";

/** A call as written: its name as written, its arguments' text, and the whole call. */
export interface LiftedCall {
  readonly name: string;
  readonly argsStr: string;
  readonly call: string;
}

/** A keeper noting the lift's reads, and the catcher's answer with its operands held, null where none is permitted. */
export interface LiftDrawHolding {
  readonly keep: KeepOperand;
  readonly answer: (
    written: LiftedCall,
    operands: readonly ArrayOperand[],
    context: EvaluatorContext,
    evaluate: () => (rewritten: string) => FormulaValue,
  ) => FormulaValue | null;
}

/** `keep`, each read it is handed without a failure noted; a failure noted refuses every hold. */
export function liftDrawHolding(keep: KeepOperand): LiftDrawHolding {
  const reads: LiftRead[] = [];
  const failed = { value: false };
  const noting: KeepOperand = (text, value, afterFailure = false, read?: OperandRead) => {
    if (afterFailure || read?.failure !== undefined) failed.value = true;
    const oneCell = read?.oneCell;
    if (oneCell !== undefined && read !== undefined)
      reads.push({ text, value: oneCell.shaped ?? value, drew: read.drew, place: oneCell.place, handed: oneCell.handed });
    keep(text, value, afterFailure, read);
  };
  const answer: LiftDrawHolding["answer"] = (written, operands, context, evaluate) => {
    const held = failed.value ? [] : heldLiftDraws(written.name.toUpperCase(), written.call, operands, reads);
    if (held.length === 0) return null;
    return withHoldingScope((hold) => evaluate()(rewrittenCarrying(written, withLiftDrawsHeld(written.call, held, hold), context)));
  };
  return { keep: noting, answer };
}

/** `rewritten`, with what was read ahead for the call as written carried over to it. */
function rewrittenCarrying({ name, argsStr, call }: LiftedCall, rewritten: string, context: EvaluatorContext): string {
  carryReadAheadThroughRewrite(context.currentCell, call, rewritten, rekeyedCall(name, argsStr, rewritten));
  return rewritten;
}
