/**
 * Which OFFSET calls whose reference a call computes (`OFFSET(IF(TRUE,A3),0,0)`) may be resolved to their reference
 * ahead, beside a choosing call (referenceCalls.ts). Permitted only where resolving one ahead of its turn, or where the
 * formula would never reach it, cannot be seen: it calls nothing but choosing and reference calls (IF, IFS, CHOOSE,
 * SWITCH, LET, INDEX, OFFSET) and logical ones (AND, OR, NOT), so it draws, reads the clock, charts and calls back
 * nothing; every value it decides by (a condition, an index, a position, a move) is written, logicals, numbers and
 * comparisons only, so it reads no cell's value, which could close a circle or coerce text against the clock's year;
 * what they answer is only a cell, a range of two cells, a LET's own name or a permitted call, never a value, comparison
 * or other name (which could read a cell where no reference is bound to it), and a
 * bracketed union only as INDEX's area, so no binding reads one as a value; it holds no text, array or arithmetic and
 * names no sheet, so a missing sheet keeps its #REF!. Pure.
 */

import { parseFunctionArgs } from "./expressionText";

type DecidesAt = (at: number, count: number) => boolean;

// For each permitted call, which arguments decide its answer rather than being answered.
const DECIDING_ARGUMENTS: Readonly<Record<string, DecidesAt>> = {
  IF: (at) => at === 0,
  CHOOSE: (at) => at === 0,
  IFS: (at) => at % 2 === 0,
  SWITCH: (at, count) => at === 0 || (at % 2 === 1 && at < count - 1),
  LET: () => false,
  INDEX: (at) => at > 0,
  OFFSET: (at) => at > 0,
  AND: () => true,
  OR: () => true,
  NOT: () => true,
};
// A sheet, text, an array, arithmetic or joining, a space (which can part a call's name from its bracket) and any
// character outside printable ASCII.
const REFUSED_CHARACTERS = /[!"{+\-*/^%&\s]|[^\x20-\x7e]/;
// One piece of a written decision: spaces, a number, a logical, a call's name with its `(` (captured), a bracket, a
// comma or a comparison. A decision is read whole as these, so nothing else (a cell run on from a digit or dot) hides.
const DECISION_PIECE = /\s+|\d+(?:\.\d+)?(?![\w.$])|(?:TRUE|FALSE)(?![\w.$(])|([A-Za-z_][\w.]*)\s*\(|[(),<>=]/iy;
const CELL = /^\$?[A-Z]{1,3}\$?\d+$/i;
// A call written whole from its first character: its name and the `(` opening it.
const CALL_START = /^([A-Za-z_\\][\w.]*)\s*\(/;
// A LET name: letters and underscores only, so no cell can be read in it.
const LET_NAME = /^[A-Za-z_]+$/;
const RANGE_OPERATOR = ":";
const BRACKET_STEP: Readonly<Record<string, number>> = { "(": 1, ")": -1 };

// The LET names in scope, upper-cased.
type Names = ReadonlySet<string>;

/** Index of the `)` closing the bracket opening at `open` of text holding no literal, or -1. */
function closeOf(text: string, open: number): number {
  const depth = { value: 0 };
  const close = [...text.slice(open)].findIndex((char) => {
    depth.value += BRACKET_STEP[char] ?? 0;
    return depth.value === 0;
  });
  return close === -1 ? -1 : open + close;
}

/** The names of the calls `decision` makes, or null where some of its text is none of DECISION_PIECE. */
function decisionCallNames(decision: string): string[] | null {
  const names: string[] = [];
  DECISION_PIECE.lastIndex = 0;
  while (DECISION_PIECE.lastIndex < decision.length) {
    const piece = DECISION_PIECE.exec(decision);
    if (piece === null) return null;
    if (piece[1] !== undefined) names.push(piece[1].toUpperCase());
  }
  return names;
}

/** Whether a deciding argument is written values alone: numbers, logicals, comparisons and permitted calls, so it holds
 *  no cell or other name, and every call in it answers a value. */
const isWrittenDecision = (arg: string): boolean => decisionCallNames(arg)?.every((name) => Object.hasOwn(DECIDING_ARGUMENTS, name)) ?? false;

/** The name and arguments of the call `text` is, whole, or null. */
function wholeCall(text: string): { name: string; args: string[] } | null {
  const start = CALL_START.exec(text);
  const open = text.indexOf("(");
  if (start === null || closeOf(text, open) !== text.length - 1) return null;
  return { name: (start[1] ?? "").toUpperCase(), args: parseFunctionArgs(text.slice(open + 1, -1)) };
}

/** Whether a reference written alone is a cell, a range of two cells, or a LET name in scope. */
function isWrittenReference(arg: string, names: Names): boolean {
  const ends = arg.split(RANGE_OPERATOR);
  if (ends.length > 1) return ends.length === 2 && ends.every((end) => CELL.test(end));
  return CELL.test(arg) || names.has(arg.toUpperCase());
}

/** Whether an answered argument can only answer a reference: a written reference, a bracketed one, a bracketed union
 *  of them where INDEX picks its area (`unions`), or a permitted call, judged in turn. No value or comparison in it reads
 *  a cell, and no chosen union is read as a value. */
function answersReference(written: string, names: Names, unions = false): boolean {
  const arg = written.trim();
  if (arg.startsWith("(") && closeOf(arg, 0) === arg.length - 1) {
    const pieces = parseFunctionArgs(arg.slice(1, -1));
    return (pieces.length === 1 || unions) && pieces.every((piece) => answersReference(piece, names));
  }
  if (isWrittenReference(arg, names)) return true;
  const call = wholeCall(arg);
  return call !== null && isPermittedCall(call.name, call.args, names);
}

/** Whether `LET(args)` is permitted: each name a LET_NAME, each binding and the calculation answering only references,
 *  read with the names bound before it. */
function isPermittedLet(args: readonly string[], names: Names): boolean {
  const bound = new Set(names);
  return args.every((written, at) => {
    const arg = written.trim();
    if (at % 2 === 1 || at === args.length - 1) return answersReference(arg, bound);
    bound.add(arg.toUpperCase());
    return LET_NAME.test(arg);
  });
}

/** Whether the call `name(args)` is permitted: one of DECIDING_ARGUMENTS, deciding by written values alone and answering
 *  only references. */
function isPermittedCall(name: string, args: readonly string[], names: Names): boolean {
  const decides = DECIDING_ARGUMENTS[name];
  if (decides === undefined || !Object.hasOwn(DECIDING_ARGUMENTS, name)) return false;
  if (name === "LET") return isPermittedLet(args, names);
  const unionsAt = (at: number): boolean => name === "INDEX" && at === 0;
  return args.every((arg, at) => (decides(at, args.length) ? isWrittenDecision(arg) : answersReference(arg, names, unionsAt(at))));
}

/** Whether the OFFSET call `text` may be resolved ahead, as the header says. */
export function mayResolveComputedOffset(text: string): boolean {
  const call = REFUSED_CHARACTERS.test(text) ? null : wholeCall(text.trim());
  return call?.name === "OFFSET" && isPermittedCall(call.name, call.args, new Set());
}
