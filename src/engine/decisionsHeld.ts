/**
 * The evaluation of a call or expression with the drawn decisions among its arguments or operands held while it is
 * calculated (heldDecisions.ts), each deciding value evaluated once, in order, as an outer LET binds its values.
 */

import { decisionHeld, drawnDecision, topLevelCalls, type DecisionReader } from "./heldDecisions";
import { readsArgumentWhenNeeded } from "./pieceByPieceCalls";
import { parseFunctionArgs } from "./expressionText";
import { functionRegistry, type FunctionDefinition } from "./registry";
import { namesMissingSheet } from "./rangeArguments";
import { isToolPakFunction } from "./emptyArgumentRefusal";
import { takesArgumentCount } from "./functionArity";
import { failureAsValue } from "./argumentFailure";
import { withHoldingScope } from "./functions/let-lambda";
import type { EvaluatorContext } from "./evaluatorContext";
import type { FormulaValue } from "./types";

/** A part of a formula, by position. */
interface Span {
  readonly start: number;
  readonly end: number;
}

type Evaluate = (formula: string) => FormulaValue;

/** How a decision is found in `context`. */
const readerIn = (context: EvaluatorContext): DecisionReader => ({
  isBuiltIn: (name) => functionRegistry.isBuiltIn(name),
  namesMissingSheet: (text) => namesMissingSheet(text, context.sheetNames),
});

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

/** `formula` evaluated by `evaluate` with the drawn decisions in `parts` held, or null when none of them is one. */
function evaluatedWithDecisionsHeld(formula: string, parts: readonly Span[], context: EvaluatorContext, evaluate: Evaluate): FormulaValue | null {
  const reader = readerIn(context);
  const found = parts.filter((part) => drawnDecision(formula.slice(part.start, part.end), reader) !== null);
  if (found.length === 0) return null;
  const evaluateShaped = failureAsValue(context.evaluateTableKeepingBlanks ?? context.evaluateTable ?? context.evaluateFormula);
  return withHoldingScope((hold) => evaluate(rewritten(formula, found, (text) => decisionHeld(text, reader, { evaluate: evaluateShaped, hold }))));
}

/** The arguments of the call `name(argsText)` that `formula` is, by position, except those it reads only when needed. */
function heldArgumentSpans(formula: string, name: string, args: readonly string[]): Span[] {
  const spans: Span[] = [];
  args.reduce((at, arg, place) => {
    const start = formula.indexOf(arg, at);
    if (!readsArgumentWhenNeeded(name, place)) spans.push({ start, end: start + arg.length });
    return start + arg.length;
  }, formula.indexOf("("));
  return spans;
}

/** Whether the call fails before it reads an argument: a count it does not take, an argument on a missing sheet, or
 *  an Analysis ToolPak function, whose scan for a logical refuses before a later argument is drawn. */
function failsBeforeReading(name: string, definition: FunctionDefinition, args: readonly string[], context: EvaluatorContext): boolean {
  if (isToolPakFunction(name) || !takesArgumentCount(definition, args.length)) return true;
  return args.some((arg, place) => !readsArgumentWhenNeeded(name, place) && namesMissingSheet(arg, context.sheetNames));
}

/** The call `formula` (`name(argsText)`) evaluated with the drawn decisions among the arguments it always reads held, or null. */
export function callWithDecisionsHeld(
  formula: string,
  call: { name: string; argsText: string; definition: FunctionDefinition },
  context: EvaluatorContext,
  evaluate: Evaluate,
): FormulaValue | null {
  const args = parseFunctionArgs(call.argsText);
  if (failsBeforeReading(call.name, call.definition, args, context)) return null;
  return evaluatedWithDecisionsHeld(formula, heldArgumentSpans(formula, call.name, args), context, evaluate);
}

/** The expression `formula` evaluated with the drawn decisions among the calls outside its brackets held, or null. */
export const expressionWithDecisionsHeld = (formula: string, context: EvaluatorContext, evaluate: Evaluate): FormulaValue | null =>
  evaluatedWithDecisionsHeld(formula, topLevelCalls(formula), context, evaluate);
