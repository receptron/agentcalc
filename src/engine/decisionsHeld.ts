/**
 * The evaluation of a call or expression with the drawn decisions among its arguments or operands held while it is
 * calculated (heldDecisions.ts), each deciding value evaluated once, in order, as LET binds its values.
 */

import { drawnDecision, type DecisionReader, type DrawnDecision } from "./heldDecisions";
import { readsArgumentWhenNeeded } from "./pieceByPieceCalls";
import { parseFunctionArgs } from "./expressionText";
import { functionRegistry } from "./registry";
import { namesMissingSheet } from "./rangeArguments";
import { failureAsValue } from "./argumentFailure";
import { withValuesHeld } from "./functions/let-lambda";
import type { EvaluatorContext } from "./evaluatorContext";
import type { FormulaValue } from "./types";

/** A part of a formula, by position. */
interface Span {
  readonly start: number;
  readonly end: number;
}

type Found = DrawnDecision & Span;

type Evaluate = (formula: string) => FormulaValue;

/** How a decision is found in `context` (heldDecisions.ts). */
const readerIn = (context: EvaluatorContext): DecisionReader => ({
  isBuiltIn: (name) => functionRegistry.isBuiltIn(name),
  namesMissingSheet: (text) => namesMissingSheet(text, context.sheetNames),
});

/** `formula` with each found decision written with the held text at the same index. */
function writtenWithHeld(formula: string, found: readonly Found[], texts: readonly string[]): string {
  const pieces: string[] = [];
  const from = found.reduce((at, decision, index) => {
    pieces.push(formula.slice(at, decision.start), decision.decidedBy(texts[index] ?? decision.decider));
    return decision.end;
  }, 0);
  pieces.push(formula.slice(from));
  return pieces.join("");
}

/** `formula` evaluated by `evaluate` with the drawn decisions in `parts` held, or null when none of them is one. */
export function evaluatedWithDecisionsHeld(formula: string, parts: readonly Span[], context: EvaluatorContext, evaluate: Evaluate): FormulaValue | null {
  const reader = readerIn(context);
  const found = parts.flatMap((part): Found[] => {
    const decision = drawnDecision(formula.slice(part.start, part.end), reader);
    return decision === null ? [] : [{ ...decision, ...part }];
  });
  if (found.length === 0) return null;
  const evaluateShaped = failureAsValue(context.evaluateTableKeepingBlanks ?? context.evaluateTable ?? context.evaluateFormula);
  const values = found.map((decision) => evaluateShaped(decision.decider));
  return withValuesHeld(values, (texts) => evaluate(writtenWithHeld(formula, found, texts)));
}

/** The arguments of the call `name(argsText)` that `formula` is, by position, except those it reads only when needed. */
export function heldArgumentSpans(formula: string, name: string, argsText: string): Span[] {
  const open = formula.length - argsText.length - 1;
  const spans: Span[] = [];
  parseFunctionArgs(argsText).reduce((at, arg, place) => {
    const start = formula.indexOf(arg, at);
    if (!readsArgumentWhenNeeded(name, place)) spans.push({ start, end: start + arg.length });
    return start + arg.length;
  }, open);
  return spans;
}
