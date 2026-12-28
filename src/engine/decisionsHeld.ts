/**
 * The evaluation of a formula with its drawn decisions held while it is calculated (heldDecisions.ts): each deciding
 * value is evaluated once, in the order the decisions are written, as an outer LET binds its values.
 */

import { decisionSpans, isDirectDraw, namesSampler, withDecisionsHeld } from "./heldDecisions";
import { askedCalls, type UnionAnswer } from "./unionArguments";
import { isCellArray } from "./cellArray";
import { bindsDrawFirst, letWithLeadingDrawsHeld, type DrawHolding } from "./letDrawsHeld";
import { mayAnswerUnion } from "./unionReach";
import { functionRegistry } from "./registry";
import { writesBindingValue } from "./unionCalls";
import { failureAsValue } from "./argumentFailure";
import { withHoldingScope } from "./functions/let-lambda";
import { decisionReader } from "./decisionReader";
import { mayHoldDecisions } from "./heldDecisionVeto";
import { alikeReferenceOf } from "./functions/chosenArgument";
import { handingArguments } from "./answeredReferences";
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
    const reference = alikeReferenceOf({ ...handingArguments(context), functionName: "LET" })(text);
    return reference !== null && isSoleReference(reference) ? reference : null;
  };

const LET_CALL = /\bLET\s*\(/i;
const answersUnion = (text: string): boolean => mayAnswerUnion(text, (called) => functionRegistry.isBuiltIn(called));

/** Whether `formula` may ask the union reading about a LET whose draws `withLetProbesHolding` holds. */
export const mayHoldLetProbes = (formula: string): boolean => mayHoldDecisions() && LET_CALL.test(formula);

/** `evaluate` given the union reading's answer `probe`; where `formula` asks it about a LET binding a draw first, it is
 *  given one that holds that LET's leading draws (letDrawsHeld.ts) as the LET is asked, and they stay held throughout. */
export function withLetProbesHolding(
  formula: string,
  context: EvaluatorContext,
  probe: UnionAnswer,
  evaluate: (answer: UnionAnswer) => FormulaValue,
): FormulaValue {
  if (!mayHoldLetProbes(formula)) return evaluate(probe);
  const reader = decisionReader(context.sheetNames);
  // A sampler draws from the cell's stream, and `drawsNothing` misses one handed to a helper or hidden by a LET name.
  const isDraw = (text: string): boolean => isDirectDraw(text, reader) && !namesSampler(text);
  const probed = (call: string): boolean => answersUnion(call) && bindsDrawFirst(call, isDraw);
  if (!askedCalls(formula).some(probed)) return evaluate(probe);
  return withHoldingScope((hold) => {
    const holding: DrawHolding = { isDirectDraw: isDraw, hold: drawHolder(context, hold) };
    return evaluate((call) => {
      const held = probed(call) ? letWithLeadingDrawsHeld(call, holding) : null;
      return held === null ? probe(call) : (probe(held) ?? held);
    });
  });
}

/** A draw evaluated as LET evaluates a binding and held with its text; the probe reads on past it where it writes the
 *  value in as LET reads it, which a table does not (the probe writes a one-cell table as its value). */
function drawHolder(context: EvaluatorContext, hold: (value: FormulaValue, written?: string) => string): DrawHolding["hold"] {
  const evaluateShaped = failureAsValue(context.evaluateTableKeepingBlanks ?? context.evaluateTable ?? context.evaluateFormula);
  const evaluateAsProbed = failureAsValue(context.evaluateFormula);
  return (written) => {
    const value = evaluateShaped(written);
    const text = hold(value, written);
    return { text, readsOn: !isCellArray(value) && writesBindingValue(evaluateAsProbed(text)) };
  };
}
