/**
 * A union (`(A1:A2,C1)`, references joined by commas inside brackets) given to a function that reads
 * every argument as a list of values is that function given each area: `SUM((A1:A2,C1))` reads as
 * `SUM(A1:A2,C1)`, as Excel adds a union's areas. Pure.
 */

import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";
import { isUnion, unionPieces } from "./referenceAreas";
import { NAME_CHARACTERS } from "./nameCharacters";
import { isToolPakFunction } from "./emptyArgumentRefusal";

// Functions whose every argument is a list of values, so a union's areas read as separate arguments.
const UNION_READERS = new Set([
  "SUM",
  "SUMSQ",
  "PRODUCT",
  "COUNT",
  "COUNTA",
  "AVERAGE",
  "AVERAGEA",
  "MAX",
  "MAXA",
  "MIN",
  "MINA",
  "MEDIAN",
  "MODE",
  "MODE.SNGL",
  "STDEV",
  "STDEV.S",
  "STDEV.P",
  "STDEVA",
  "STDEVP",
  "STDEVPA",
  "VAR",
  "VAR.S",
  "VAR.P",
  "VARA",
  "VARP",
  "VARPA",
  "AVEDEV",
  "DEVSQ",
  "SEM",
  "IQR",
  "VARIATION",
  "GEOMEAN",
  "HARMEAN",
  "KURT",
  "SKEW",
  "SKEW.P",
  "MODE.MULT",
  "AND",
  "OR",
  "XOR",
]);

// Functions whose arguments from this one on are lists of values (NPV's values after its rate, SUBTOTAL's
// references after its function number). AGGREGATE is not here: in its array form a k follows the
// array, and splicing a union's areas in would move it.
const VALUE_LISTS_FROM: Readonly<Record<string, number>> = { NPV: 1, SUBTOTAL: 1 };

/** Whether a function given a union as its argument at `position` (from 0) reads its areas as separate arguments.
 *  An Analysis ToolPak function never does: once an add-in, it reads values, not references (`GCD((A1,B1))` is #VALUE!). */
export const readsUnionAreas = (name: string, position = 0): boolean => {
  const upper = name.toUpperCase();
  if (isToolPakFunction(upper)) return false;
  return UNION_READERS.has(upper) || position >= (VALUE_LISTS_FROM[upper] ?? Number.POSITIVE_INFINITY);
};

// Inside a call that evaluates its pieces itself, nothing is rewritten up front: a LET or LAMBDA may bind
// a reader's name (`LET(MAX, LAMBDA(…), MAX((A1,B1)))`), and IF and the like read only the piece they
// choose. Each piece is rewritten when it is evaluated.
const EVALUATES_ITS_PIECES = /^(?:LET|LAMBDA|IF|IFS|IFERROR|IFNA|CHOOSE|SWITCH)$/i;
// ISOMITTED reads its argument's text, never its value, so a choice there is never decided into what it chose.
const READS_ITS_TEXT = /^ISOMITTED$/i;

// A union is written as a bracket opening an argument: right after a call's bracket or a comma.
const MAY_HOLD_UNION = /[(,]\s*\(/;
const NAME_BEFORE = new RegExp(String.raw`(?<![${NAME_CHARACTERS}$])([A-Za-z][A-Za-z0-9.]*)\s*$`, "u");
const ARGUMENT_START = /[(,]\s*$/;
const UNION_OPEN = new RegExp(String.raw`(?<![${NAME_CHARACTERS}$]\s*)\(`, "gu");
const ARGUMENT_END = /\s*[,)]/y;

/** Whether an argument ends at `from`: only spaces before the next `,` or `)`. */
function endsArgumentAt(blanked: string, from: number): boolean {
  ARGUMENT_END.lastIndex = from;
  return ARGUMENT_END.test(blanked);
}
// The longest function name, with room for spaces before its bracket.
const NAME_WINDOW = 64;

/** A bracket open at this point: the call it belongs to (empty for a plain bracket), and whether a
 *  call that evaluates its pieces itself encloses it. */
interface Opening {
  name: string;
  insideDeferred: boolean;
  /** Which argument the scan is in, from 0, counted by the commas met at this bracket's own level. */
  position: number;
}

function openingAt(blanked: string, index: number, outer: Opening | undefined): Opening {
  const name = NAME_BEFORE.exec(blanked.slice(Math.max(0, index - NAME_WINDOW), index))?.[1] ?? "";
  return { name, insideDeferred: (outer?.insideDeferred ?? false) || EVALUATES_ITS_PIECES.test(name) || READS_ITS_TEXT.test(name), position: 0 };
}

/** The argument a call answers with as written (`IF(…,(A1,B1),…)` → `(A1,B1)`), or null. Without one, no call is read. */
export type UnionAnswer = (call: string) => string | null;

const CALL_START = /[A-Za-z][A-Za-z0-9.]*\s*\(/y;

/** Where the argument starting at `index` closes: its bracket, or a call's; -1 when it is neither. */
function argumentClose(blanked: string, index: number): number {
  if (blanked[index] === "(") return closingBracket(blanked, index);
  CALL_START.lastIndex = index;
  return CALL_START.test(blanked) ? closingBracket(blanked, CALL_START.lastIndex - 1) : -1;
}

/** Whether a union is written somewhere between `from` and `to`: a bracket, not a call's, holding one. */
function holdsUnion(formula: string, blanked: string, from: number, to: number): boolean {
  // A call's own bracket (`CHOOSE(A2,A1:A3,B1)`) holds its arguments, not a union.
  const opens = Array.from(blanked.slice(from, to).matchAll(UNION_OPEN), (match) => from + match.index);
  return opens.some((open) => {
    const close = closingBracket(blanked, open);
    return close !== -1 && isUnion(formula.slice(open, close + 1));
  });
}

/** Whether a union is written anywhere in `text`. */
export const writesUnion = (text: string): boolean => holdsUnion(text, blankedLiterals(text), 0, text.length);

/** A function's whole argument at `index` written anew, and where it closes; or null to leave it. A call
 *  holding a union is written as the argument it answers with, so a condition it evaluates is evaluated
 *  once (`ROWS(IF(c,(A1,B1),A2))` reads the union, or A2). For a reader, a union is written as its areas. */
function argumentAt(
  formula: string,
  blanked: string,
  index: number,
  enclosing: Opening | undefined,
  reading: Reading,
): { written: string; close: number } | null {
  if (!enclosing || enclosing.insideDeferred || enclosing.name === "") return null;
  const { answer, spreadsAreas } = reading;
  const reader = spreadsAreas && readsUnionAreas(enclosing.name, enclosing.position);
  if (!ARGUMENT_START.test(blanked.slice(Math.max(0, index - NAME_WINDOW), index))) return null;
  const close = argumentClose(blanked, index);
  if (close === -1 || !endsArgumentAt(blanked, close + 1)) return null;
  const argument = formula.slice(index, close + 1);
  // A call is asked only when a union is written inside it: any other call is left exactly as it was.
  const answered = isUnion(argument) ? (reader ? argument : null) : holdsUnion(formula, blanked, index, close) ? answer(argument) : null;
  if (answered === null) return null;
  return { written: reader && isUnion(answered) ? (unionPieces(answered) ?? []).join(",") : answered, close };
}

const noCalls: UnionAnswer = () => null;

/** How a pass writes arguments anew: each call asked about through `answer`, and each union given to a union-reading
 *  function as its areas where `spreadsAreas`. */
interface Reading {
  answer: UnionAnswer;
  spreadsAreas: boolean;
}

/** `formula` with each union given to a union-reading function written as its areas, in one pass; a
 *  call answering a union is read through `answer`. */
export const spreadUnionArguments = (formula: string, answer: UnionAnswer = noCalls): string => argumentsWritten(formula, { answer, spreadsAreas: true });

/** The calls `spreadUnionArguments` asks `answer` about in `formula`, in the order written. */
export function askedCalls(formula: string): string[] {
  const asked: string[] = [];
  argumentsWritten(formula, { answer: (call) => (asked.push(call), null), spreadsAreas: false });
  return asked;
}

/** `formula` with each call `spreadUnionArguments` asks about written as `answer` gives it, every union as written. */
export const askedCallsWritten = (formula: string, answer: UnionAnswer): string => argumentsWritten(formula, { answer, spreadsAreas: false });

/** `formula` with its arguments written anew by `reading`, in one pass. */
function argumentsWritten(formula: string, reading: Reading): string {
  if (!MAY_HOLD_UNION.test(formula)) return formula;
  const blanked = blankedLiterals(formula);
  const pieces: string[] = [];
  const opened: Opening[] = [];
  const cursor = { at: 0, index: 0 };
  while (cursor.index < blanked.length) {
    const char = blanked[cursor.index] ?? "";
    const rewritten = char === "(" || /[A-Za-z]/.test(char) ? argumentAt(formula, blanked, cursor.index, opened.at(-1), reading) : null;
    if (rewritten) {
      pieces.push(formula.slice(cursor.at, cursor.index), rewritten.written);
      cursor.at = cursor.index = rewritten.close + 1;
      continue;
    }
    if (char === "(") opened.push(openingAt(blanked, cursor.index, opened.at(-1)));
    // An array constant's commas are its own, so it is opened as a bracket that is no call.
    if (char === "{") opened.push({ name: "", insideDeferred: opened.at(-1)?.insideDeferred ?? false, position: 0 });
    if (char === ")" || char === "}") opened.pop();
    const current = opened.at(-1);
    if (char === "," && current) current.position += 1;
    cursor.index += 1;
  }
  pieces.push(formula.slice(cursor.at));
  return pieces.join("");
}
