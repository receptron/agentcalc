/**
 * Which OFFSET calls whose reference a call computes (`OFFSET(IF(TRUE,A3),0,0)`) may be resolved to their reference
 * ahead, beside a choosing call (referenceCalls.ts). Permitted only where resolving one ahead of its turn, or where the
 * formula would never reach it, cannot be seen: it calls nothing but choosing and reference calls (IF, IFS, CHOOSE,
 * SWITCH, LET, INDEX, OFFSET) and logical ones (AND, OR, NOT), so it draws, reads the clock, charts and calls back
 * nothing; every value it decides by (a condition, an index, a position, a move) is written, logicals, numbers and
 * comparisons only, so it reads no cell's value, which could close a circle or coerce text against the clock's year;
 * cells and other names stand only where they are answered as references; it holds no text, array or arithmetic and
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
const ANCHOR = /\$/g;
const OPENS_CALL = /^\s*\(/;
const LOGICAL = /^(?:TRUE|FALSE)$/;
const CELL_OR_LOGICAL = /^(?:[A-Z]{1,3}\d+|TRUE|FALSE)$/;
const BRACKET_STEP: Readonly<Record<string, number>> = { "(": 1, ")": -1 };

/** A name written in `text`: its spelling without anchors, upper-cased, and whether a call opens after it. */
interface WrittenName {
  readonly name: string;
  readonly calls: boolean;
  readonly open: number;
}

const writtenNames = (text: string): WrittenName[] =>
  [...text.matchAll(WRITTEN_NAME)].map((match) => {
    const end = match.index + match[0].length;
    const calls = OPENS_CALL.test(text.slice(end));
    return { name: match[0].replace(ANCHOR, "").toUpperCase(), calls, open: calls ? text.indexOf("(", end) : -1 };
  });

/** Index of the `)` closing the bracket opening at `open` of text holding no literal, or -1. */
function closeOf(text: string, open: number): number {
  const depth = { value: 0 };
  const close = [...text.slice(open)].findIndex((char) => {
    depth.value += BRACKET_STEP[char] ?? 0;
    return depth.value === 0;
  });
  return close === -1 ? -1 : open + close;
}

/** Whether a deciding argument is written values alone: no name but a logical or a permitted call. */
const isWrittenDecision = (arg: string): boolean =>
  writtenNames(arg).every(({ name, calls }) => (calls ? Object.hasOwn(DECIDING_ARGUMENTS, name) : LOGICAL.test(name)));

/** Whether the permitted call opening at `open` of `text` decides by written values alone. */
function decidesByWrittenValues(text: string, name: string, open: number): boolean {
  const close = closeOf(text, open);
  if (close === -1) return false;
  const args = parseFunctionArgs(text.slice(open + 1, close));
  const decides = DECIDING_ARGUMENTS[name];
  return decides !== undefined && args.every((arg, at) => !decides(at, args.length) || isWrittenDecision(arg));
}

/** Whether the name is permitted where it stands: a permitted call deciding by written values, a cell, a logical or a
 *  name no function has. */
function isPermittedName(text: string, written: WrittenName, isFunctionName: (name: string) => boolean): boolean {
  if (written.calls) return decidesByWrittenValues(text, written.name, written.open);
  return CELL_OR_LOGICAL.test(written.name) || !isFunctionName(written.name);
}

/** Whether the OFFSET call `text` may be resolved ahead, as the header says. */
export function mayResolveComputedOffset(text: string, isFunctionName: (name: string) => boolean): boolean {
  if (REFUSED_CHARACTERS.test(text)) return false;
  return writtenNames(text).every((written) => isPermittedName(text, written, isFunctionName));
}
