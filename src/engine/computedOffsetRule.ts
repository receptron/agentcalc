/**
 * Which OFFSET calls whose reference a call computes (`OFFSET(IF(TRUE,A3),0,0)`) may be resolved to their reference
 * ahead, beside a choosing call (referenceCalls.ts). Permitted only where resolving one ahead of its turn, or where the
 * formula would never reach it, cannot be seen: it calls nothing but choosing and reference calls (IF, IFS, CHOOSE,
 * SWITCH, LET, INDEX, OFFSET) and logical ones (AND, OR, NOT), so it draws, reads the clock, charts and calls back
 * nothing; every value it decides by (a condition, an index, a position, a move) is written, logicals, numbers and
 * comparisons only, so it reads no cell's value, which could close a circle or coerce text against the clock's year;
 * what they answer is only a cell, range, name, bracketed union or permitted call, never a value or comparison; it holds
 * no text, array or arithmetic and
 * names no sheet, so a missing sheet keeps its #REF!. Pure: whether a name is a function's is injected.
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
// A sheet, text, an array, arithmetic or joining, and any character outside printable ASCII.
const REFUSED_CHARACTERS = /[!"{+\-*/^%&]|[^\x20-\x7e]/;
// A name with its `$` anchors, so `A$2` is read whole as a cell.
const WRITTEN_NAME = /(?<![\w.$])\$?[A-Za-z_\\][\w.$]*/g;
const OPENS_CALL = /^\s*\(/;
const LOGICAL = /^(?:TRUE|FALSE)$/i;
const CELL = /^\$?[A-Z]{1,3}\$?\d+$/i;
// A call written whole from its first character: its name and the `(` opening it.
const CALL_START = /^([A-Za-z_\\][\w.]*)\s*\(/;
// A cell, range or name with its anchors, written alone.
const REFERENCE_TEXT = /^\$?[A-Za-z_\\][\w.$]*(?::\$?[A-Za-z_\\][\w.$]*)?$/;
const BRACKET_STEP: Readonly<Record<string, number>> = { "(": 1, ")": -1 };

type IsFunctionName = (name: string) => boolean;

/** Index of the `)` closing the bracket opening at `open` of text holding no literal, or -1. */
function closeOf(text: string, open: number): number {
  const depth = { value: 0 };
  const close = [...text.slice(open)].findIndex((char) => {
    depth.value += BRACKET_STEP[char] ?? 0;
    return depth.value === 0;
  });
  return close === -1 ? -1 : open + close;
}

/** Whether a deciding argument is written values alone: every name in it a logical or a permitted call's, so it holds
 *  no cell or other name, and every call in it answers a value. */
const isWrittenDecision = (arg: string): boolean =>
  [...arg.matchAll(WRITTEN_NAME)].every((match) => {
    const name = match[0].toUpperCase();
    return OPENS_CALL.test(arg.slice(match.index + match[0].length)) ? Object.hasOwn(DECIDING_ARGUMENTS, name) : LOGICAL.test(name);
  });

/** The name and arguments of the call `text` is, whole, or null. */
function wholeCall(text: string): { name: string; args: string[] } | null {
  const start = CALL_START.exec(text);
  const open = text.indexOf("(");
  if (start === null || closeOf(text, open) !== text.length - 1) return null;
  return { name: (start[1] ?? "").toUpperCase(), args: parseFunctionArgs(text.slice(open + 1, -1)) };
}

/** Whether an answered argument can only answer a reference: a cell, or a name no function has; a range or bracketed
 *  union of them; or a permitted call, judged in turn. No value or comparison in it reads a cell. */
function answersReference(written: string, isFunctionName: IsFunctionName): boolean {
  const arg = written.trim();
  if (arg.startsWith("(") && closeOf(arg, 0) === arg.length - 1)
    return parseFunctionArgs(arg.slice(1, -1)).every((piece) => answersReference(piece, isFunctionName));
  if (REFERENCE_TEXT.test(arg)) return arg.split(":").every((name) => CELL.test(name) || !isFunctionName(name.toUpperCase()));
  const call = wholeCall(arg);
  return call !== null && isPermittedCall(call.name, call.args, isFunctionName);
}

/** Whether the call `name(args)` is permitted: one of DECIDING_ARGUMENTS, deciding by written values alone and answering
 *  only references. */
function isPermittedCall(name: string, args: readonly string[], isFunctionName: IsFunctionName): boolean {
  const decides = DECIDING_ARGUMENTS[name];
  if (decides === undefined || !Object.hasOwn(DECIDING_ARGUMENTS, name)) return false;
  return args.every((arg, at) => (decides(at, args.length) ? isWrittenDecision(arg) : answersReference(arg, isFunctionName)));
}

/** Whether the OFFSET call `text` may be resolved ahead, as the header says. */
export function mayResolveComputedOffset(text: string, isFunctionName: IsFunctionName): boolean {
  const call = REFUSED_CHARACTERS.test(text) ? null : wholeCall(text.trim());
  return call?.name === "OFFSET" && isPermittedCall(call.name, call.args, isFunctionName);
}
