/**
 * The evaluation of a formula with its drawn decisions held while it is calculated (heldDecisions.ts): each deciding
 * value is evaluated once, in the order the decisions are written, as an outer LET binds its values.
 */

import { decisionSpans, vetoesDecisions, withDecisionsHeld } from "./heldDecisions";
import { failureAsValue } from "./argumentFailure";
import { withHoldingScope } from "./functions/let-lambda";
import { decisionReader } from "./decisionReader";
import { mayHoldDecisions, withHoldingVetoed } from "./heldDecisionVeto";
import type { EvaluatorContext } from "./evaluatorContext";
import type { FormulaValue } from "./types";

const DECIDING_CALL = /\b(?:IF|IFS|CHOOSE|SWITCH)\s*\(/i;
// A chooser may be written as a name before it is called (`LET(fn,IF,fn(…))`), so any spelling of one counts here.
const CHOOSER_NAME = /IF|CHOOSE|SWITCH/i;

/** How `formula` is evaluated: `evaluate` for a formula with its decisions held, `evaluateAsWritten` for one holding
 *  none, here or in anything it evaluates. */
export interface DecisionEvaluation {
  readonly evaluate: (formula: string) => FormulaValue;
  readonly evaluateAsWritten: (formula: string) => FormulaValue;
}

/** `formula` evaluated with its drawn decisions held, or with none held in anything it evaluates where it may fail on
 *  a missing sheet ahead of a draw or is nested past Excel's limit; null when there is nothing to hold or veto. */
export function evaluatedWithDecisionsHeld(formula: string, context: EvaluatorContext, evaluation: DecisionEvaluation): FormulaValue | null {
  if (!mayHoldDecisions() || !CHOOSER_NAME.test(formula)) return null;
  const reader = decisionReader(context.sheetNames);
  if (vetoesDecisions(formula, reader)) return withHoldingVetoed(() => evaluation.evaluateAsWritten(formula));
  if (!DECIDING_CALL.test(formula)) return null;
  const spans = decisionSpans(formula, reader);
  if (spans.length === 0) return null;
  const evaluateShaped = failureAsValue(context.evaluateTableKeepingBlanks ?? context.evaluateTable ?? context.evaluateFormula);
  return withHoldingScope((hold) => evaluation.evaluate(withDecisionsHeld(formula, spans, reader, { evaluate: evaluateShaped, hold })));
}
