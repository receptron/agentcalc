/**
 * A call whose lift read its call operands one cell each, took a draw, and fell back to the call's own reading: every
 * call operand's value the lift read is written in that operand's place, held as LET holds a bound value, so the call
 * reads those operands as the same calls bound by LET do (`LET(h,RANDARRAY(1),SEQUENCE(1,1,h+0))`): a drawing one drawn
 * once, and none read again by the rewritten call's own lift.
 * PERMITTED only where the call is a public built-in `keptCall` permits (no Database function) other than LET and
 * LAMBDA, written whole with an argument count it takes; the lift read every call operand of the call, no value was
 * handed by a decision, and at least one read drew; no argument, outside the call operands the lift read, may hand a
 * callback (`mayHandCallback`, error literals read as values), unless the call is a catcher, which takes none; no
 * argument holding such an operand writes a range operator outside them and outside every call holding none of them
 * (read from tokens; a range beside a held value reads otherwise than beside LET's bound name, a range inside such a
 * call is that call's argument); and every operand read is a call standing within one argument, between brackets, commas or operators (a value
 * followed by a bracket is read as a call), that is a value LET already holds (`LET.VALUE(n)`), or answers a value by its
 * grammar (valueGrammar.ts), is one `keepsOperand` permits and hands no function by name (`handsNoFunction`: a workbook
 * function may count its calls); at least one drawing one stands short of its whole argument (kept alone by
 * computedRangeReads.ts).
 * Anything else is read as before. Pure: the registry is read for which names are built in and what they take.
 */

import type { ArrayOperand } from "./arrayExpression";
import { argumentStarts } from "./argumentStarts";
import { handsNoFunction, keepsOperand, keptCall, keptKey, mayHandCallback } from "./computedRangeReads";
import { parseFunctionArgs } from "./expressionText";
import { formulaTokens, isOther, type FormulaToken } from "./formulaTokens";
import { isHeldValueCall } from "./functions/let-lambda";
import { takesArgumentCount } from "./functionArity";
import { functionRegistry, isPublicBuiltIn } from "./registry";
import { blankedLiterals } from "./percentOperator";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";
import { answersValueByGrammar } from "./valueGrammar";
import type { FormulaValue } from "./types";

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

// The catchers, which take no callback, so an argument binding its own names (`SUM(LET(x,1,x))`) is no callback to them.
const CATCHERS: ReadonlySet<string> = new Set(["IFERROR", "IFNA"]);

// Calls whose arguments bind names or hand callbacks, read otherwise than with a value held in an operand's place.
const BINDERS: ReadonlySet<string> = new Set(["LET", "LAMBDA"]);

/** Whether the call `name` of `count` arguments may read its lift's reads held: a public built-in `keptCall` permits
 *  that binds no names and takes that many arguments, so its reading answers rather than refusing the count. */
const holdsLiftReads = (name: string, count: number): boolean => {
  const definition = functionRegistry.get(name);
  return definition !== undefined && isPublicBuiltIn(name) && keptCall(name) && !BINDERS.has(name) && takesArgumentCount(definition, count);
};

/** The operands of the call `name`'s call `call` whose lift read `reads` to hold; empty where none is permitted. */
export function heldLiftDraws(name: string, call: string, operands: readonly ArrayOperand[], reads: readonly LiftRead[]): HeldLiftDraw[] {
  const calls = operands.filter(({ kind }) => kind === "call").length;
  if (!reads.some(({ drew }) => drew) || reads.length !== calls || reads.some(({ handed }) => handed)) return [];
  const spans = callArguments(call);
  if (spans === null || !holdsLiftReads(name, spans.length) || spans.some((span) => refusesHolding(name, span, operands))) return [];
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
const AFTER_HELD: ReadonlySet<string> = new Set([")", ",", "+", "-", "*", "/", "^", "&", "=", "<", ">"]);

/** Whether `operand` stands in `call` between an opening bracket, a comma or an operator and a closing bracket, a comma
 *  or an operator, so its held value is read as LET's bound name is. */
const standsAlone = (call: string, { start, end }: ArrayOperand): boolean =>
  BEFORE_HELD.has(call.slice(0, start).trimEnd().at(-1) ?? "") && AFTER_HELD.has(call.slice(end).trimStart().at(0) ?? "");

/** Whether the argument `span` of the call `name` refuses its operands held: outside the call operands standing in it,
 *  it may hand a callback (a catcher takes none), or, holding one, writes a range operator outside every call that
 *  holds none of them (a range inside such a call is that call's argument, beside no held value). */
function refusesHolding(name: string, span: ArgumentSpan, operands: readonly ArrayOperand[]): boolean {
  const inside = operands.filter(({ kind, start, end }) => kind === "call" && start >= span.start && end <= span.end);
  const local = inside.map(({ start, end }) => ({ start: start - span.start, end: end - span.start }));
  const outside = engineTokens(withPiecesBlanked(span.text, local));
  if (!CATCHERS.has(name) && mayHandCallback(outside.map((token) => (token.kind === "error" ? "0" : token.text)).join(""))) return true;
  if (local.length === 0 || !outside.some((token) => isOther(token, ":"))) return false;
  return engineTokens(withPiecesBlanked(span.text, [...local, ...callsHoldingNone(span.text, local)])).some((token) => isOther(token, ":"));
}

/** `text`'s tokens as the evaluator writes it, its literals blanked in place (`"a"":b"` hides no range) and every error
 *  literal the engine writes read as one (`#CALC!/MYADD` hides no name). */
const engineTokens = (text: string): FormulaToken[] => formulaTokens(blankedLiterals(text), SPREADSHEET_ERRORS);

/** A piece of an argument's text, from `start` up to `end`. */
interface Piece {
  readonly start: number;
  readonly end: number;
}

/** Each call written in `text` that overlaps none of `held`, from its name to its closing bracket, read from its tokens
 *  so an error literal (`#N/A/SUM(A1:A3)`) hides no call. */
function callsHoldingNone(text: string, held: readonly Piece[]): Piece[] {
  const tokens = engineTokens(text);
  const starts = tokenStarts(tokens);
  const closing = pastClosingParentheses(tokens);
  const overlapsHeld = overlapCheck(held);
  return tokens.flatMap((token, index) => {
    if (token.kind !== "word" || !isOther(tokens[index + 1], "(")) return [];
    const piece = { start: starts[index] ?? 0, end: starts[closing.get(index + 1) ?? tokens.length] ?? text.length };
    return overlapsHeld(piece) ? [] : [piece];
  });
}

/** Whether a piece overlaps any of `held`, asked of pieces in order of their starts: one cursor walks the held union. */
function overlapCheck(held: readonly Piece[]): (piece: Piece) => boolean {
  const union = unionOf(held);
  const cursor = { at: 0 };
  return (piece) => {
    while ((union[cursor.at]?.end ?? Infinity) <= piece.start) cursor.at += 1;
    const next = union[cursor.at];
    return next !== undefined && next.start < piece.end;
  };
}

/** `pieces` merged where they overlap, in order: disjoint, so their ends rise with their starts. */
function unionOf(pieces: readonly Piece[]): Piece[] {
  const ordered = [...pieces].sort((left, right) => left.start - right.start);
  return ordered.reduce<Piece[]>((merged, piece) => {
    const last = merged.at(-1);
    if (last !== undefined && piece.start < last.end) merged[merged.length - 1] = { start: last.start, end: Math.max(last.end, piece.end) };
    else merged.push(piece);
    return merged;
  }, []);
}

/** Where each token starts in the text, and the text's length after the last. */
function tokenStarts(tokens: readonly FormulaToken[]): number[] {
  const starts = [0];
  tokens.forEach((token, index) => starts.push((starts[index] ?? 0) + token.text.length));
  return starts;
}

/** For each `(` token's index, the index just past the `)` closing it; one left open closes nowhere. */
function pastClosingParentheses(tokens: readonly FormulaToken[]): Map<number, number> {
  const open: number[] = [];
  const closing = new Map<number, number>();
  tokens.forEach((token, index) => {
    if (isOther(token, "(")) open.push(index);
    const opened = isOther(token, ")") ? open.pop() : undefined;
    if (opened !== undefined) closing.set(opened, index + 1);
  });
  return closing;
}

/** `text` with each outermost of `pieces` written as `0`. */
function withPiecesBlanked(text: string, pieces: readonly Piece[]): string {
  const ordered = [...pieces].sort((left, right) => left.start - right.start || right.end - left.end);
  const reach = { end: -1 };
  const outermost = ordered.filter((piece) => {
    const isInside = piece.end <= reach.end;
    reach.end = Math.max(reach.end, piece.end);
    return !isInside;
  });
  const written: string[] = [];
  const cursor = { at: 0 };
  outermost.forEach(({ start, end }) => {
    written.push(text.slice(cursor.at, start), "0");
    cursor.at = end;
  });
  written.push(text.slice(cursor.at));
  return written.join("");
}

/** Whether `operand` stands within `span`, short of the whole argument. */
const isPartOf = (operand: ArrayOperand, span: ArgumentSpan): boolean =>
  operand.start >= span.start && operand.end <= span.end && keptKey(span.text) !== keptKey(operand.text);

/** Where each argument of the call stands in `call`; null where it is not one call whose arguments are all found. */
function callArguments(call: string): ArgumentSpan[] | null {
  const trimmed = call.trim();
  const lead = call.length - call.trimStart().length;
  const starts = argumentStarts(trimmed);
  const args = parseFunctionArgs(trimmed.slice(trimmed.indexOf("(") + 1, -1));
  if (starts === null || args.length === 0 || starts.length !== args.length) return null;
  return args.map((text, at) => ({ start: lead + (starts[at] ?? 0), end: lead + (starts[at] ?? 0) + text.length, text }));
}

/** `call` with each held operand's text replaced by the text `hold` writes for the value the lift drew, last first. */
export const withLiftDrawsHeld = (call: string, held: readonly HeldLiftDraw[], hold: (value: FormulaValue, written?: string) => string): string =>
  [...held]
    .sort((left, right) => right.operand.start - left.operand.start)
    .reduce((text, { operand, value }) => text.slice(0, operand.start) + hold(value, operand.text) + text.slice(operand.end), call);
