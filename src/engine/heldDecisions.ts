/**
 * A choosing call whose deciding argument may answer anew when evaluated again (`IF(RAND()<0.5,A11,A1)`) is decided
 * once where it is read: the deciding value is held, as LET holds a value it binds, and written in its place, so the
 * call can be read ahead and answers the reference it chooses (`ISBLANK(IF(RAND()<2,A11,A1))` is TRUE).
 * Pure: evaluation, holding, and what the workbook knows of names, sheets and argument counts are injected.
 */

import { evaluatesAlike } from "./answersAlike";
import { parseFunctionArgs } from "./expressionText";
import { stripOuterParens } from "./outerParens";
import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";
import { isSoleReference } from "./spillCandidate";
import { isLoneLiteral } from "./stringLiterals";
import { soleCell } from "./blankChoice";
import { MAX_BRACKET_DEPTH } from "./drawingFallback";
import { deepestBracket } from "./aggregateDrawnValues";
import type { FormulaValue } from "./types";

const PAIR = 2;

/** Whether a deciding call of `count` arguments may answer with the one at `place`, past its first. */
const ANSWERS_AT: Readonly<Record<string, (place: number, count: number) => boolean>> = {
  IF: (place) => place <= PAIR,
  IFS: (place) => place % PAIR === 1,
  CHOOSE: () => true,
  SWITCH: (place, count) => place % PAIR === 0 || (place === count - 1 && count % PAIR === 0),
};

/** The calls that read their first argument and the rest only when needed: the deciding calls and the catchers. */
const CHOOSING = new Set([...Object.keys(ANSWERS_AT), "IFERROR", "IFNA"]);

const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
const LOGICAL = /^(?:TRUE|FALSE)$/i;

/** Whether `text` is written as one value: a number, a text literal, a logical, or one cell. */
function isWrittenScalar(text: string): boolean {
  const inner = stripOuterParens(text.trim()).trim();
  return NUMBER.test(inner) || isLoneLiteral(inner) || LOGICAL.test(inner) || soleCell(inner) !== null;
}

/** Whether `name` reads its first argument before answering and its others only when needed. */
export const isChoosingCall = (name: string): boolean => CHOOSING.has(name);

/** Whether a call's count is one its handler takes, beyond the registry's bounds: IFS in pairs. */
export const takesOwnCount = (name: string, count: number): boolean => name !== "IFS" || count % PAIR === 0;

const CALL_NAME = /^([A-Za-z_][\w.]*)\s*\(/;

/** A call that is `text` whole, brackets around it aside: its name and arguments; or null. */
export function wholeCall(text: string): { name: string; args: string[] } | null {
  const call = stripOuterParens(text.trim()).trim();
  const match = CALL_NAME.exec(call);
  const open = match === null ? -1 : match[0].length - 1;
  if (match === null || closingBracket(blankedLiterals(call), open) !== call.length - 1) return null;
  return { name: (match[1] ?? "").toUpperCase(), args: parseFunctionArgs(call.slice(open + 1, -1)) };
}

/** A deciding call's deciding argument, and the call written with a held value's text in its place. */
export interface DrawnDecision {
  readonly decider: string;
  readonly decidedBy: (held: string) => string;
}

/** What finding and reaching a decision needs to know of the workbook. */
export interface DecisionReader {
  readonly isBuiltIn: (name: string) => boolean;
  readonly mentionsMissingSheet: (text: string) => boolean;
  readonly takesArguments: (name: string, count: number) => boolean;
  readonly namesFunction: (text: string) => boolean;
  /** Whether the built-in `name` reads its argument at `place` only when it needs it. */
  readonly readsWhenNeeded: (name: string, place: number) => boolean;
  /** Whether `name` refuses before reading any argument (an Analysis ToolPak function scanning for a logical). */
  readonly refusesBeforeReading: (name: string) => boolean;
}

/** The deciding call `text` (IF, IFS, CHOOSE, SWITCH) as a decision to hold, or null. Held: a call taking its count of
 *  arguments, whose first argument may answer anew and is no such decision itself, whose other arguments answer alike,
 *  each of which is an answer or a value written (a SWITCH case, a later IFS condition), no answer of which is a
 *  function, and one answer of which is a reference written (`A1`, `A1:B3`, `Sheet2!A1`). Any other call is read as
 *  before. */
export function drawnDecision(text: string, reader: DecisionReader): DrawnDecision | null {
  const call = wholeCall(text);
  const answersAt = call === null ? undefined : ANSWERS_AT[call.name];
  if (call === null || answersAt === undefined || !reader.takesArguments(call.name, call.args.length) || !takesOwnCount(call.name, call.args.length))
    return null;
  const [decider, ...rest] = call.args;
  const answers = rest.filter((_, at) => answersAt(at + 1, call.args.length));
  const others = rest.filter((_, at) => !answersAt(at + 1, call.args.length));
  if (!answers.some((answer) => isSoleReference(stripOuterParens(answer.trim()).trim())) || !others.every(isWrittenScalar)) return null;
  if (!rest.every((arg) => evaluatesAlike(arg, reader.isBuiltIn)) || answers.some(reader.namesFunction)) return null;
  if (decider === undefined || evaluatesAlike(decider, reader.isBuiltIn) || drawnDecision(decider, reader) !== null) return null;
  return { decider, decidedBy: (held) => `${call.name}(${[held, ...rest].join(",")})` };
}

/** How a decision is held: its deciding argument's value, and the text standing for a value while it is held. */
export interface Holding {
  readonly evaluate: (text: string) => FormulaValue;
  readonly hold: (value: FormulaValue) => string;
}

/** A part of a formula, by position. */
export interface Span {
  readonly start: number;
  readonly end: number;
}

/** `formula` with each drawn decision in `spans` written with its deciding value held, in order. */
export function withDecisionsHeld(formula: string, spans: readonly Span[], reader: DecisionReader, holding: Holding): string {
  const pieces: string[] = [];
  const from = spans.reduce((at, span) => {
    const text = formula.slice(span.start, span.end);
    const decision = drawnDecision(text, reader);
    pieces.push(formula.slice(at, span.start), decision === null ? text : decision.decidedBy(holding.hold(holding.evaluate(decision.decider))));
    return span.end;
  }, 0);
  pieces.push(formula.slice(from));
  return pieces.join("");
}

/** The drawn decisions in `formula`, in the order written: among its calls outside every call, and within the
 *  arguments a built-in function reads before it answers (a choosing call's first), unless the call fails before
 *  reading them (a count it does not take, a refusal ahead of all). None in a formula naming a sheet the workbook
 *  lacks, whose failure may come ahead of any draw, or nested past Excel's limit. */
export const decisionSpans = (formula: string, reader: DecisionReader): Span[] =>
  // Past Excel's nesting limit a formula keeps main's path, so the scan stays bounded however deep it is written.
  reader.mentionsMissingSheet(formula) || deepestBracket(blankedLiterals(formula)) > MAX_BRACKET_DEPTH ? [] : spansIn(formula, reader, 0);

function spansIn(formula: string, reader: DecisionReader, offset: number): Span[] {
  return topLevelCalls(formula).flatMap(({ start, end }) => {
    const text = formula.slice(start, end);
    const at = { start: offset + start, end: offset + end };
    if (drawnDecision(text, reader) !== null) return [at];
    return readArguments(text, reader).flatMap((arg) => spansIn(arg.text, reader, at.start + arg.start));
  });
}

/** Whether the call `name` reads its argument at `place` before it answers. */
const readsBeforeAnswering = (reader: DecisionReader, name: string, place: number): boolean =>
  (place === 0 && isChoosingCall(name)) || !reader.readsWhenNeeded(name, place);

/** The arguments the call `text` reads before it answers, by position in `text`; none for a call that is not a
 *  built-in function or fails before reading them. */
function readArguments(text: string, reader: DecisionReader): { text: string; start: number }[] {
  const call = wholeCall(text);
  if (call === null || !reader.isBuiltIn(call.name) || reader.refusesBeforeReading(call.name)) return [];
  if (!reader.takesArguments(call.name, call.args.length) || !takesOwnCount(call.name, call.args.length)) return [];
  const read = (place: number): boolean => readsBeforeAnswering(reader, call.name, place);
  const spans: { text: string; start: number }[] = [];
  call.args.reduce((from, arg, place) => {
    const start = text.indexOf(arg, from);
    if (read(place)) spans.push({ text: arg, start });
    return start + arg.length;
  }, text.indexOf("("));
  return spans;
}

const CALL_START = /[A-Za-z_][\w.]*\s*\(/y;
const NAME_CHARACTER = /[\w.!$]/;

/** The calls written in `formula` outside every call and array, brackets that only group looked into, by position;
 *  but one beside a range operator (`:`). None for a formula with a call left open. */
export function topLevelCalls(formula: string): Span[] {
  const blanked = blankedLiterals(formula);
  const calls: Span[] = [];
  const state = { at: 0, arrays: 0, open: false };
  while (state.at < blanked.length && !state.open) {
    const call = callAt(blanked, state);
    if (call !== null && !besideRange(blanked, call)) calls.push(call);
    state.at = call?.end ?? state.at + 1;
  }
  return state.open ? [] : calls;
}

/** The call starting at `state.at` outside every array, or null, counting the arrays passed in `state`. */
function callAt(blanked: string, state: { at: number; arrays: number; open: boolean }): Span | null {
  const char = blanked[state.at] ?? "";
  if (char === "{") state.arrays += 1;
  if (char === "}") state.arrays -= 1;
  if (state.arrays !== 0 || NAME_CHARACTER.test(blanked[state.at - 1] ?? "")) return null;
  CALL_START.lastIndex = state.at;
  const match = CALL_START.exec(blanked);
  if (match === null) return null;
  const close = closingBracket(blanked, state.at + match[0].length - 1);
  state.open = close < 0;
  return close < 0 ? null : { start: state.at, end: close + 1 };
}

/** Whether a range operator stands next to the call, spaces and brackets aside. */
const besideRange = (blanked: string, { start, end }: Span): boolean =>
  blanked
    .slice(0, start)
    .replace(/[\s(]*$/, "")
    .endsWith(":") ||
  blanked
    .slice(end)
    .replace(/^[\s)]*/, "")
    .startsWith(":");
