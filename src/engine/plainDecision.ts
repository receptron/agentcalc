/**
 * A decision written plainly enough that its chosen argument may stand in for it, beside a range operator. What is
 * permitted is listed, and anything else is left to the range's own reading, so some safe forms are refused too: IF,
 * IFS (in pairs), CHOOSE or SWITCH whose first argument calls only RAND or RANDBETWEEN and whose other arguments are each
 * a written value or a cell, with no array constant, range or spaced bracket in it; and the range's other end one cell,
 * the range the whole formula or a whole argument of SUM, ROWS or another plain reader held by no other
 * call, in the cell's own formula.
 */

import { takesOwnCount } from "./heldDecisions";
import { isBareName, writtenNames } from "./calledText";
import { closingBracket } from "./referenceCalls";
import { blankedLiterals } from "./percentOperator";
import { parseFunctionArgs } from "./expressionText";
import { isWrittenValue } from "./writtenValue";

const DECIDING_CALLS: ReadonlySet<string> = new Set(["IF", "IFS", "CHOOSE", "SWITCH"]);
const DRAWING_CALLS: ReadonlySet<string> = new Set(["RAND", "RANDBETWEEN"]);
const UNPLAIN_MARKS = /[{:!%]|[\w.]\s+\(/;
const CELL = /^\$?[A-Z]{1,3}\$?\d+$/i;
const CELL_BEFORE = /\$?[A-Z]{1,3}\$?\d+$/i;
const CELL_AFTER = /^\$?[A-Z]{1,3}\$?\d+/i;
const OPENS = ["(", ","];
const CLOSES = [")", ","];
// The calls a range standing as their whole argument is read by alone, before any other argument's error matters.
export const READERS: ReadonlySet<string> = new Set(["SUM", "ROWS", "COLUMNS", "COUNT", "COUNTA", "AVERAGE", "MIN", "MAX", "PRODUCT"]);
const CALL_NAME_BEFORE = /(?<![\w.])[A-Z][\w.]*$/i;

/** Whether `arg` is a written value or one cell. */
const isPlainArm = (arg: string): boolean => isWrittenValue(arg) || CELL.test(arg.trim());

/** Whether `decider` names no table and calls only RAND or RANDBETWEEN. */
const isPlainDecider = (decider: string): boolean =>
  writtenNames(decider).every((written) =>
    written.callOpen === -1 ? !isBareName(written) || CELL.test(written.name) : DRAWING_CALLS.has(written.name.toUpperCase()),
  );

/** Whether the call `parts` (its whole text `call`) is a plain decision. */
export function isPlainDecision(parts: { name: string; args: readonly string[] }, call: string): boolean {
  if (!DECIDING_CALLS.has(parts.name) || !takesOwnCount(parts.name, parts.args.length) || UNPLAIN_MARKS.test(blankedLiterals(call))) return false;
  return isPlainDecider(parts.args[0] ?? "") && parts.args.slice(1).every(isPlainArm);
}

/** Whether the call at `start` to `end` (exclusive) of `text` ends a range whose other end is one cell, the operator
 *  touching both, and the range is the whole formula or a whole argument of a listed reader, so no intersection, union,
 *  chain, percent or name is glued to it. */
export function endsBesideOneCell(text: string, start: number, end: number): boolean {
  const span = rangeBesideOneCell(text, start, end);
  return span !== null && standsAlone(text, span.from, span.to);
}

/** `endsBesideOneCell`, the range a whole argument of a listed reader rather than the whole formula: the reader answers
 *  one value whatever the range's shape, so the range spills nothing. */
export function endsInReaderArgument(text: string, start: number, end: number): boolean {
  const span = rangeBesideOneCell(text, start, end);
  return span !== null && enclosingOpen(blankedLiterals(text), span.from) !== -1 && standsAlone(text, span.from, span.to);
}

/** Where the range the call at `start` to `end` (exclusive) of `text` ends, its other end one cell touching the
 *  operator, starts and ends (exclusive); null where there is no such range. */
function rangeBesideOneCell(text: string, start: number, end: number): { from: number; to: number } | null {
  if (text[end] === ":") {
    const cell = CELL_AFTER.exec(text.slice(end + 1))?.[0];
    return cell === undefined ? null : { from: start, to: end + 1 + cell.length };
  }
  const cell = text[start - 1] === ":" ? CELL_BEFORE.exec(text.slice(0, start - 1))?.[0] : undefined;
  return cell === undefined ? null : { from: start - 1 - cell.length, to: end };
}

/** Whether `text` from `start` to `end` (exclusive) is the whole formula, or a whole argument of a call `READERS` lists
 *  held by no other call: a reference call around it would read it again, a group or union join it to another error. */
function standsAlone(text: string, start: number, end: number): boolean {
  const blanked = blankedLiterals(text);
  const [reader, ...outer] = enclosingCalls(blanked, start);
  if (reader === undefined) return (start === 0 || (start === 1 && text[0] === "=")) && end === text.length;
  if (reader === null || !READERS.has(reader) || outer.length > 0) return false;
  return OPENS.includes(blanked[start - 1] ?? "") && CLOSES.includes(blanked[end] ?? "");
}

/** The names of the calls whose brackets hold position `at` of `blanked` (uppercased), innermost first, null for a
 *  bracket that is no call's (a group or a union). */
function enclosingCalls(blanked: string, at: number): (string | null)[] {
  const open = enclosingOpen(blanked, at);
  if (open === -1) return [];
  const name = CALL_NAME_BEFORE.exec(blanked.slice(0, open))?.[0];
  return [name === undefined ? null : name.toUpperCase(), ...enclosingCalls(blanked, open)];
}

/** Where the bracket holding position `at` of `blanked` opens, or -1 at the top level. */
function enclosingOpen(blanked: string, at: number): number {
  const depth = { value: 0 };
  const back = [...blanked.slice(0, at)].reverse().findIndex((char) => {
    if (char === ")") depth.value += 1;
    else if (char === "(" && depth.value-- === 0) return true;
    return false;
  });
  return back === -1 ? -1 : at - back - 1;
}

// A call opening right after `:`, which `writtenNames` reads as part of the range rather than as a call.
const CALL_AFTER_COLON = /:\s*\$?[A-Z_][\w.]*\s*\(/i;

/** Whether every call written in `text` is given an argument count it takes (`takesArguments`): a miscounted one fails
 *  the whole formula, which a decision taken out of it must not turn into a later error. A call right after `:` is not
 *  counted, so `text` holding one is refused. */
export function callsTakeTheirCounts(text: string, takesArguments: (name: string, count: number) => boolean): boolean {
  const blanked = blankedLiterals(text);
  if (CALL_AFTER_COLON.test(blanked)) return false;
  return writtenNames(text).every((written) => {
    if (written.callOpen === -1) return true;
    const close = closingBracket(blanked, written.callOpen);
    const args = close === -1 ? [] : parseFunctionArgs(text.slice(written.callOpen + 1, close));
    return close !== -1 && takesArguments(written.name.toUpperCase(), args.length);
  });
}
