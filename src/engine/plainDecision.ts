/**
 * A decision written plainly enough that its chosen argument may stand in for it, beside a range operator. What is
 * permitted is listed, and anything else is left to the range's own reading, so some safe forms are refused too: IF,
 * IFS (in pairs), CHOOSE or SWITCH whose first argument calls only RAND or RANDBETWEEN and whose other arguments are each
 * a written value or a cell, with no array constant, range or spaced bracket in it; and the range's other end one cell,
 * the range standing alone as an argument.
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
const OPENS = ["", "(", ",", "="];
const CLOSES = ["", ")", ","];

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
 *  touching both, and the range stands alone as an argument: nothing but a bracket, a comma or the formula's edge on
 *  either side, so no intersection, chain, percent or name glued to it. */
export function endsBesideOneCell(text: string, start: number, end: number): boolean {
  if (text[end] === ":") {
    const cell = CELL_AFTER.exec(text.slice(end + 1))?.[0];
    return cell !== undefined && standsAlone(text, start, end + 1 + cell.length);
  }
  const cell = text[start - 1] === ":" ? CELL_BEFORE.exec(text.slice(0, start - 1))?.[0] : undefined;
  return cell !== undefined && standsAlone(text, start - 1 - cell.length, end);
}

/** Whether `text` from `start` to `end` (exclusive) has only a bracket, a comma or the edge on either side. */
const standsAlone = (text: string, start: number, end: number): boolean => OPENS.includes(text[start - 1] ?? "") && CLOSES.includes(text[end] ?? "");

/** Whether every call written in `text` is given an argument count it takes (`takesArguments`): a miscounted one fails
 *  the whole formula, which a decision taken out of it must not turn into a later error. */
export function callsTakeTheirCounts(text: string, takesArguments: (name: string, count: number) => boolean): boolean {
  const blanked = blankedLiterals(text);
  return writtenNames(text).every((written) => {
    if (written.callOpen === -1) return true;
    const close = closingBracket(blanked, written.callOpen);
    const args = close === -1 ? [] : parseFunctionArgs(text.slice(written.callOpen + 1, close));
    return close !== -1 && takesArguments(written.name.toUpperCase(), args.length);
  });
}
