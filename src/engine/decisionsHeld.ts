/**
 * The evaluation of a formula with its drawn decisions held while it is calculated (heldDecisions.ts): each deciding
 * value is evaluated once, in the order the decisions are written, as an outer LET binds its values.
 */

import {
  decisionSpans,
  drawnDecision,
  isDirectDraw,
  namesSampler,
  spansInWrittenOrder,
  withDecisionsHeld,
  type DecisionReader,
  type Span,
} from "./heldDecisions";
import { cellFormulaTexts } from "./cellFormulaTexts";
import { askedCalls, type UnionAnswer } from "./unionArguments";
import { isCellArray } from "./cellArray";
import { bindsDrawFirst, letWithLeadingDrawsHeld, type DrawHolding } from "./letDrawsHeld";
import { mayAnswerUnion } from "./unionReach";
import { functionRegistry } from "./registry";
import { writesBindingValue } from "./unionCalls";
import { failureAsValue } from "./argumentFailure";
import { holderIn, withHoldingScope, type Holdings } from "./functions/let-lambda";
import { decisionReader } from "./decisionReader";
import { mayHoldDecisions } from "./heldDecisionVeto";
import { alikeReferenceOf } from "./functions/chosenArgument";
import { handingArguments } from "./answeredReferences";
import { isSoleReference } from "./spillCandidate";
import { handedOperandsOf } from "./decidingOperands";
import { argumentStarts } from "./argumentStarts";
import { isDecidedByKept } from "./operandAlone";
import type { CellCoordinates } from "./cellCoordinates";
import type { EvaluatorContext } from "./evaluatorContext";
import type { FormulaValue } from "./types";

const DECIDING_CALL = /\b(?:IF|IFS|CHOOSE|SWITCH)\s*\(/i;

/** `formula` evaluated by `evaluate` with its drawn decisions held, or null when it has none it may hold. */
export function evaluatedWithDecisionsHeld(formula: string, context: EvaluatorContext, evaluate: (formula: string) => FormulaValue): FormulaValue | null {
  if (!mayHoldDecisions() || !DECIDING_CALL.test(formula)) return null;
  const reader = decisionReader(context.sheetNames);
  const spans = heldSpans(formula, reader);
  if (spans.length === 0 || isDecidedAlready(formula, spans, reader, context.currentCell)) return null;
  const evaluateShaped = failureAsValue(context.evaluateTableKeepingBlanks ?? context.evaluateTable ?? context.evaluateFormula);
  const reference = pickedReferenceOf(context);
  return withHoldingScope((hold) => evaluate(withDecisionsHeld(formula, spans, reader, { evaluate: evaluateShaped, hold, reference })));
}

/** The decisions `formula` holds: in written order (heldDecisions.ts `spansInWrittenOrder`) only where it is the whole cell
 *  formula, as a fragment the evaluator reads on its own sits among draws of the cell it cannot see. */
function heldSpans(formula: string, reader: DecisionReader): Span[] {
  const spans = decisionSpans(formula, reader);
  const isCellFormula = cellFormulaTexts().some((text) => text.trim().replace(/^=/, "").trim() === formula.trim());
  return isCellFormula ? spansInWrittenOrder(formula, spans, reader) : spans;
}

/** Whether every decision `spans` holds in `formula` is decided by one operand a decision of `formula` itself kept for
 *  its calculation element by element (decidingOperands.ts), with nothing beside it that draws (operandAlone.ts):
 *  PERMITTED to go unheld only then, as holding would calculate that operand again; anything else is held as before. */
function isDecidedAlready(formula: string, spans: readonly Span[], reader: DecisionReader, cell: CellCoordinates | undefined): boolean {
  const kept = handedOperandsOf(cell, formula);
  const lead = formula.length - formula.trimStart().length;
  return (
    kept.length > 0 &&
    spans.every(({ start, end }) => {
      const text = formula.slice(start, end);
      const decider = drawnDecision(text, reader)?.decider.trim();
      const [first] = argumentStarts(text) ?? [];
      return decider !== undefined && first !== undefined && isDecidedByKept(decider, start - lead + first, kept);
    })
  );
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

/** Whether `formula` may ask the union reading about a LET whose draws `letProbesHolding` holds. */
export const mayHoldLetProbes = (formula: string): boolean => mayHoldDecisions() && LET_CALL.test(formula);

/** The union reading's answer to give `formula`'s evaluation: `probe`, or, where `formula` asks it about a LET binding a
 *  draw first, one that holds that LET's leading draws (letDrawsHeld.ts) as the LET is asked, in `holdings`, which the
 *  caller releases once the evaluation is done. Returns before the evaluation, which a chain of cells nests per cell. */
export function letProbesHolding(formula: string, context: EvaluatorContext, probe: UnionAnswer): { answer: UnionAnswer; holdings?: Holdings } {
  if (!mayHoldLetProbes(formula)) return { answer: probe };
  const reader = decisionReader(context.sheetNames);
  // A sampler draws from the cell's stream, and `drawsNothing` misses one handed to a helper or hidden by a LET name.
  const isDraw = (text: string): boolean => isDirectDraw(text, reader) && !namesSampler(text);
  const probed = (call: string): boolean => answersUnion(call) && bindsDrawFirst(call, isDraw);
  if (!askedCalls(formula).some(probed)) return { answer: probe };
  const holdings: Holdings = [];
  const holding: DrawHolding = { isDirectDraw: isDraw, hold: drawHolder(context, holderIn(holdings)) };
  const answer: UnionAnswer = (call) => {
    const held = probed(call) ? letWithLeadingDrawsHeld(call, holding) : null;
    return held === null ? probe(call) : (probe(held) ?? held);
  };
  return { answer, holdings };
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
