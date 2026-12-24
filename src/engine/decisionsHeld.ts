/**
 * The evaluation of a formula with its drawn decisions held while it is calculated (heldDecisions.ts): each deciding
 * value is evaluated once, in the order the decisions are written, as an outer LET binds its values.
 */

import { decisionHeld, drawnDecision, isChoosingCall, topLevelCalls, wholeCall, type DecisionReader, type Span } from "./heldDecisions";
import { readsArgumentWhenNeeded } from "./pieceByPieceCalls";
import { isToolPakFunction } from "./emptyArgumentRefusal";
import { failureAsValue } from "./argumentFailure";
import { withHoldingScope } from "./functions/let-lambda";
import { decisionReader } from "./decisionReader";
import type { EvaluatorContext } from "./evaluatorContext";
import type { FormulaValue } from "./types";

type Evaluate = (formula: string) => FormulaValue;

const CHOOSING_CALL = /\b(?:IF|IFS|CHOOSE|SWITCH|IFERROR|IFNA)\s*\(/i;

/** `formula` with each span written as `writeSpan` writes it, in order. */
function rewritten(formula: string, spans: readonly Span[], writeSpan: (text: string) => string): string {
  const pieces: string[] = [];
  const from = spans.reduce((at, span) => {
    pieces.push(formula.slice(at, span.start), writeSpan(formula.slice(span.start, span.end)));
    return span.end;
  }, 0);
  pieces.push(formula.slice(from));
  return pieces.join("");
}

/** The drawn decisions in `formula` from `offset`, in the order written: among its calls outside every call, and
 *  within the arguments a built-in function reads before it answers, unless the call fails before reading them. */
function decisionSpans(formula: string, offset: number, reader: DecisionReader): Span[] {
  return topLevelCalls(formula).flatMap(({ start, end }) => {
    const text = formula.slice(start, end);
    const at = { start: offset + start, end: offset + end };
    return drawnDecision(text, reader) !== null ? [at] : argumentSpans(text, reader).flatMap((arg) => decisionSpans(arg.text, at.start + arg.start, reader));
  });
}

/** Whether the call `name` reads its argument at `place` before it answers: a choosing call its first. */
const readsBeforeAnswering = (name: string, place: number): boolean => !readsArgumentWhenNeeded(name, place) || (place === 0 && isChoosingCall(name));

/** The arguments the call `text` reads before it answers, by position in `text`; none for a call that is not a
 *  built-in function, takes no such count, names a missing sheet, or scans for a logical before reading (Analysis ToolPak). */
function argumentSpans(text: string, reader: DecisionReader): { text: string; start: number }[] {
  const call = wholeCall(text);
  if (call === null || !reader.isBuiltIn(call.name) || isToolPakFunction(call.name) || !reader.takesArguments(call.name, call.args.length)) return [];
  if (call.args.some((arg, place) => readsBeforeAnswering(call.name, place) && reader.namesMissingSheet(arg))) return [];
  const spans: { text: string; start: number }[] = [];
  call.args.reduce((from, arg, place) => {
    const start = text.indexOf(arg, from);
    if (readsBeforeAnswering(call.name, place)) spans.push({ text: arg, start });
    return start + arg.length;
  }, text.indexOf("("));
  return spans;
}

/** `formula` evaluated by `evaluate` with its drawn decisions held, or null when it has none. */
export function evaluatedWithDecisionsHeld(formula: string, context: EvaluatorContext, evaluate: Evaluate): FormulaValue | null {
  if (!CHOOSING_CALL.test(formula)) return null;
  const reader = decisionReader(context.sheetNames);
  const found = decisionSpans(formula, 0, reader);
  if (found.length === 0) return null;
  const evaluateShaped = failureAsValue(context.evaluateTableKeepingBlanks ?? context.evaluateTable ?? context.evaluateFormula);
  return withHoldingScope((hold) => evaluate(rewritten(formula, found, (text) => decisionHeld(text, reader, { evaluate: evaluateShaped, hold }))));
}
