/**
 * The evaluation of a formula with its drawn decisions held while it is calculated (heldDecisions.ts): each deciding
 * value is evaluated once, in the order the decisions are written, as an outer LET binds its values.
 */

import { decisionSpans, withDecisionsHeld } from "./heldDecisions";
import { failureAsValue } from "./argumentFailure";
import { withHoldingScope } from "./functions/let-lambda";
import { decisionReader } from "./decisionReader";
import { mayHoldDecisions, withHoldingVetoed } from "./heldDecisionVeto";
import type { EvaluatorContext } from "./evaluatorContext";
import type { FormulaValue } from "./types";

const DECIDING_CALL = /\b(?:IF|IFS|CHOOSE|SWITCH)\s*\(/i;

/** `formula` evaluated by `evaluate` with its drawn decisions held, or with none held in anything it evaluates where it
 *  names a sheet the workbook lacks; null when it has no decision to hold. */
export function evaluatedWithDecisionsHeld(formula: string, context: EvaluatorContext, evaluate: (formula: string) => FormulaValue): FormulaValue | null {
  if (!mayHoldDecisions() || !DECIDING_CALL.test(formula)) return null;
  const reader = decisionReader(context.sheetNames);
  if (reader.mentionsMissingSheet(formula)) return withHoldingVetoed(() => evaluate(formula));
  const spans = decisionSpans(formula, reader);
  if (spans.length === 0) return null;
  const evaluateShaped = failureAsValue(context.evaluateTableKeepingBlanks ?? context.evaluateTable ?? context.evaluateFormula);
  return withHoldingScope((hold) => evaluate(withDecisionsHeld(formula, spans, reader, { evaluate: evaluateShaped, hold })));
}
