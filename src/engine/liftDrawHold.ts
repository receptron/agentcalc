/**
 * A catcher (IFERROR, IFNA) whose lift read its call operands one cell each, took a draw, and fell back to the catcher's
 * own reading: every call operand's value the lift read is written in that operand's place, held as LET holds a bound
 * value, so the catcher reads those calls as the same calls bound by LET do (`LET(h,RANDARRAY(1),IFERROR(h/0,A1))`): a
 * drawing one drawn once, and none read again by the rewritten call's own lift.
 * PERMITTED only where the catcher has its two arguments, the lift read every call operand of the call, no value was
 * handed by a decision, at least one read drew, neither argument writes a range operator outside the call operands the
 * lift read (a scalar call such as `SUM(A1:A3)` is none, so its colon counts; a range beside a held value reads otherwise
 * than beside LET's bound name), and every operand read is a call standing within one of the two arguments, between
 * brackets, commas or operators (a value followed by a bracket is read as a call), that is a value LET already holds
 * (`LET.VALUE(n)`), or answers a value by its grammar (valueGrammar.ts), is one `keepsOperand` permits and hands no
 * function by name (`handsNoFunction`: a workbook function may count its calls); at least one drawing one stands short
 * of its whole argument (kept alone by computedRangeReads.ts).
 * Anything else is read as before. Pure: the registry is read for which names are built in.
 */

import type { ArrayOperand } from "./arrayExpression";
import { argumentStarts } from "./argumentStarts";
import { handsNoFunction, keepsOperand, keptKey } from "./computedRangeReads";
import { parseFunctionArgs } from "./expressionText";
import { formulaTokens, isOther } from "./formulaTokens";
import { isHeldValueCall } from "./functions/let-lambda";
import { isPublicBuiltIn } from "./registry";
import { answersValueByGrammar } from "./valueGrammar";
import type { FormulaValue } from "./types";

const CATCHERS: ReadonlySet<string> = new Set(["IFERROR", "IFNA"]);
const CATCHER_ARGUMENTS = 2;

/** A call operand the lift read one cell of: its text, its place among the operands, the value read (a one-cell table
 *  kept as one where the call's shape is asked for), whether reading it drew, and whether a decision handed the value. */
export interface LiftRead {
  readonly text: string;
  readonly place: number;
  readonly value: FormulaValue;
  readonly drew: boolean;
  readonly handed: boolean;
}

/** An operand to hold and the value the lift read for it. */
export interface HeldLiftDraw {
  readonly operand: ArrayOperand;
  readonly value: FormulaValue;
}

/** Where an argument of the call stands in its text, from `start` up to `end`, and its text. */
interface ArgumentSpan {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/** The operands of the catcher `name`'s call `call` whose lift read `reads` to hold; empty where none is permitted. */
export function heldLiftDraws(name: string, call: string, operands: readonly ArrayOperand[], reads: readonly LiftRead[]): HeldLiftDraw[] {
  const calls = operands.filter(({ kind }) => kind === "call").length;
  if (!CATCHERS.has(name) || !reads.some(({ drew }) => drew) || reads.length !== calls || reads.some(({ handed }) => handed)) return [];
  const spans = catcherArguments(call);
  if (spans === null || spans.some((span) => writesRange(span, operands))) return [];
  const held = reads.map((read) => ({ read, operand: operands[read.place] }));
  const permitted = held.every(({ read, operand }) => operand !== undefined && isHeldOperand(operand, read, spans) && standsAlone(call, operand));
  const short = held.some(({ read, operand }) => read.drew && operand !== undefined && spans.some((span) => isPartOf(operand, span)));
  return permitted && short ? held.flatMap(({ read, operand }) => (operand === undefined ? [] : [{ operand, value: read.value }])) : [];
}

/** Whether `operand` is the call `read` read, within one of `spans`: a value LET already holds, or one answering a value
 *  by its grammar, kept, and handing no function by name. */
const isHeldOperand = (operand: ArrayOperand, read: LiftRead, spans: readonly ArgumentSpan[]): boolean =>
  operand.kind === "call" &&
  operand.text === read.text &&
  spans.some((span) => operand.start >= span.start && operand.end <= span.end) &&
  (isHeldValueCall(operand.text) || (answersValueByGrammar(operand.text, isPublicBuiltIn) && keepsOperand(operand.text) && handsNoFunction(operand.text)));

// What may stand next to a held operand, spaces aside: a space or bracket after a value reads it as a call or an intersection.
const BEFORE_HELD: ReadonlySet<string> = new Set(["(", ",", "+", "-", "*", "/", "^", "&", "=", "<", ">"]);
const AFTER_HELD: ReadonlySet<string> = new Set([")", ",", "+", "-", "*", "/", "^", "&", "=", "<", ">", "%"]);

/** Whether `operand` stands in `call` between an opening bracket, a comma or an operator and a closing bracket, a comma
 *  or an operator, so its held value is read as LET's bound name is. */
const standsAlone = (call: string, { start, end }: ArrayOperand): boolean =>
  BEFORE_HELD.has(call.slice(0, start).trimEnd().at(-1) ?? "") && AFTER_HELD.has(call.slice(end).trimStart().at(0) ?? "");

/** Whether `span` writes a range operator outside the call operands, those the lift read, standing in it. */
function writesRange(span: ArgumentSpan, operands: readonly ArrayOperand[]): boolean {
  const inside = operands.filter(({ kind, start, end }) => kind === "call" && start >= span.start && end <= span.end);
  const blanked = [...inside]
    .sort((left, right) => right.start - left.start)
    .reduce((text, { start, end }) => text.slice(0, start - span.start) + "0" + text.slice(end - span.start), span.text);
  return formulaTokens(blanked).some((token) => isOther(token, ":"));
}

/** Whether `operand` stands within `span`, short of the whole argument. */
const isPartOf = (operand: ArrayOperand, span: ArgumentSpan): boolean =>
  operand.start >= span.start && operand.end <= span.end && keptKey(span.text) !== keptKey(operand.text);

/** Where each of the catcher call's two arguments stands in `call`; null where it is not one call of two arguments. */
function catcherArguments(call: string): ArgumentSpan[] | null {
  const trimmed = call.trim();
  const lead = call.length - call.trimStart().length;
  const starts = argumentStarts(trimmed);
  const args = parseFunctionArgs(trimmed.slice(trimmed.indexOf("(") + 1, -1));
  if (starts === null || starts.length !== CATCHER_ARGUMENTS || args.length !== CATCHER_ARGUMENTS) return null;
  return args.map((text, at) => ({ start: lead + (starts[at] ?? 0), end: lead + (starts[at] ?? 0) + text.length, text }));
}

/** `call` with each held operand's text replaced by the text `hold` writes for the value the lift drew, last first. */
export const withLiftDrawsHeld = (call: string, held: readonly HeldLiftDraw[], hold: (value: FormulaValue, written?: string) => string): string =>
  [...held]
    .sort((left, right) => right.operand.start - left.operand.start)
    .reduce((text, { operand, value }) => text.slice(0, operand.start) + hold(value, operand.text) + text.slice(operand.end), call);
