/**
 * The evaluation of a formula with its drawn decisions held while it is calculated (heldDecisions.ts): each deciding
 * value is evaluated once, in the order the decisions are written, as an outer LET binds its values.
 */

import { decisionSpans, isDirectDraw, withDecisionsHeld } from "./heldDecisions";
import { askedCalls, askedCallsWritten } from "./unionArguments";
import { bindsDrawFirst, letWithLeadingDrawsHeld } from "./letDrawsHeld";
import { mayAnswerUnion } from "./unionReach";
import { functionRegistry } from "./registry";
import { writesBindingValue } from "./unionCalls";
import { failureAsValue } from "./argumentFailure";
import { withHoldingScope } from "./functions/let-lambda";
import { decisionReader } from "./decisionReader";
import { mayHoldDecisions } from "./heldDecisionVeto";
import { alikeReferenceOf } from "./functions/chosenArgument";
import { isSoleReference } from "./spillCandidate";
import type { EvaluatorContext } from "./evaluatorContext";
import type { FormulaValue } from "./types";

const DECIDING_CALL = /\b(?:IF|IFS|CHOOSE|SWITCH)\s*\(/i;

/** `formula` evaluated by `evaluate` with its drawn decisions held, or null when it has none it may hold. */
export function evaluatedWithDecisionsHeld(formula: string, context: EvaluatorContext, evaluate: (formula: string) => FormulaValue): FormulaValue | null {
  if (!mayHoldDecisions() || !DECIDING_CALL.test(formula)) return null;
  const reader = decisionReader(context.sheetNames);
  const spans = decisionSpans(formula, reader);
  if (spans.length === 0) return null;
  const evaluateShaped = failureAsValue(context.evaluateTableKeepingBlanks ?? context.evaluateTable ?? context.evaluateFormula);
  const reference = pickedReferenceOf(context);
  return withHoldingScope((hold) => evaluate(withDecisionsHeld(formula, spans, reader, { evaluate: evaluateShaped, hold, reference })));
}

/** The one reference a decider picks without drawing, as LET binds it (`boundReference` in let-lambda.ts). */
const pickedReferenceOf =
  (context: EvaluatorContext) =>
  (text: string): string | null => {
    const reference = alikeReferenceOf({ ...context, functionName: "LET" })(text);
    return reference !== null && isSoleReference(reference) ? reference : null;
  };

const LET_CALL = /\bLET\s*\(/i;
const answersUnion = (text: string): boolean => mayAnswerUnion(text, (called) => functionRegistry.isBuiltIn(called));

/** `formula` evaluated by `evaluate` with the leading draws of each LET the union reading probes held (letDrawsHeld.ts),
 *  or null when it probes none that binds a draw first. */
export function evaluatedWithLetDrawsHeld(formula: string, context: EvaluatorContext, evaluate: (formula: string) => FormulaValue): FormulaValue | null {
  if (!mayHoldDecisions() || !LET_CALL.test(formula)) return null;
  const reader = decisionReader(context.sheetNames);
  const isDraw = (text: string): boolean => isDirectDraw(text, reader);
  const probed = (call: string): boolean => answersUnion(call) && bindsDrawFirst(call, isDraw);
  if (!askedCalls(formula).some(probed)) return null;
  const evaluateShaped = failureAsValue(context.evaluateTableKeepingBlanks ?? context.evaluateTable ?? context.evaluateFormula);
  const evaluateAsProbed = failureAsValue(context.evaluateFormula);
  return withHoldingScope((hold) => {
    const holdDraw = (written: string): { text: string; readsOn: boolean } => {
      const text = hold(evaluateShaped(written), written);
      return { text, readsOn: writesBindingValue(evaluateAsProbed(text)) };
    };
    return evaluate(askedCallsWritten(formula, (call) => (probed(call) ? letWithLeadingDrawsHeld(call, { isDirectDraw: isDraw, hold: holdDraw }) : null)));
  });
}
