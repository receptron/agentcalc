/**
 * XLOOKUP's if_not_found is read only when nothing matches. A one-cell OFFSET that draws, written as the whole of it, is
 * left as written by the reading ahead of reference calls, so it draws only when XLOOKUP reads it, in its turn; XLOOKUP
 * then reads it as the reference it names, a blank cell kept blank, as it reads the reference resolved ahead.
 */

import { parseFunctionArgs } from "./expressionText";
import { blankedLiterals } from "./percentOperator";
import { enclosingCalls } from "./pieceByPieceCalls";
import { isOneCellReference } from "./functions/table-args";
import { isSoleReference } from "./spillCandidate";
import { answersTable } from "./registry";
import { besideRangeOperator } from "./rangeOperandValues";
import { codeUnits } from "./codeUnits";

const IF_NOT_FOUND_AT = 3;
const ONE_CELL_OFFSET_ARGUMENTS = 3;
const OFFSET_CALL = /^OFFSET\s*\(/i;
const XLOOKUP_CALL_ENDING = /XLOOKUP\s*\($/i;

/** What the predicates read with: the `)` closing the `(` at `open` of literal-blanked text, or -1, and whether text draws. */
export interface FallbackReading {
  readonly closeOf: (blanked: string, open: number) => number;
  readonly draws: (text: string) => boolean;
}

/** Whether XLOOKUP's arguments are a lookup value that is no table and lookup and return ranges written as references. */
const looksUpOneValueInRanges = ([value = "", lookup = "", returned = ""]: string[]): boolean =>
  !answersTable(value.trim()) && isSoleReference(lookup.trim()) && isSoleReference(returned.trim());

/** Whether `text` is one OFFSET call of one cell (no height or width) of a cell, that draws. */
function isDrawingOneCellOffset(text: string, reading: FallbackReading): boolean {
  const open = text.indexOf("(");
  if (!OFFSET_CALL.test(text) || reading.closeOf(blankedLiterals(text), open) !== text.length - 1) return false;
  const offsetArgs = parseFunctionArgs(text.slice(open + 1, -1));
  return offsetArgs.length <= ONE_CELL_OFFSET_ARGUMENTS && isOneCellReference((offsetArgs[0] ?? "").trim()) && reading.draws(text);
}

/** Whether XLOOKUP's arguments as written hold back their if_not_found: a drawing one-cell OFFSET, the lookup reading
 *  one value in written ranges. */
export const holdsDrawingFallback = (args: string[], reading: FallbackReading): boolean =>
  looksUpOneValueInRanges(args) && isDrawingOneCellOffset(args[IF_NOT_FOUND_AT]?.trim() ?? "", reading);

/** The argument of the call opened at `open` of literal-blanked text that position `at` is in, counted from 0. */
function argumentIndexAt(blanked: string, open: number, at: number): number {
  const depth = { value: 0, commas: 0 };
  codeUnits(blanked.slice(open + 1, at)).forEach((char) => {
    if (char === "(" || char === "{") depth.value += 1;
    else if (char === ")" || char === "}") depth.value -= 1;
    else if (char === "," && depth.value === 0) depth.commas += 1;
  });
  return depth.commas;
}

/** Whether the call starting at `at` of `formula` is the held if_not_found of an XLOOKUP that is its only enclosing call,
 *  stands beside no range operator, and holds it back (holdsDrawingFallback). */
export function isHeldFallbackAt(formula: string, at: number, reading: FallbackReading): boolean {
  const blanked = blankedLiterals(formula);
  const calls = enclosingCalls(blanked, at);
  if (calls.length !== 1 || calls[0] !== "XLOOKUP") return false;
  const open = blanked.lastIndexOf("(", at);
  const start = XLOOKUP_CALL_ENDING.exec(blanked.slice(0, open + 1))?.index ?? -1;
  const close = reading.closeOf(blanked, open);
  if (start === -1 || close === -1 || besideRangeOperator(formula, start, close + 1)) return false;
  return argumentIndexAt(blanked, open, at) === IF_NOT_FOUND_AT && holdsDrawingFallback(parseFunctionArgs(formula.slice(open + 1, close)), reading);
}
