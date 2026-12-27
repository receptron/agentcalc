/**
 * Which LET range ends may be read with their names written in place and their choices decided (passedReference.ts).
 * Permitted only where that reading cannot differ from the LET's own: the LET calls nothing but choosing and logical
 * functions, so calculating it again draws, reads the clock and calls back nothing; it writes no range, so no whole
 * column bounded to the used area or bound name read as a column reaches it; it names no sheet, so no missing one is
 * hidden; and the formula holds no intersection, which the splice beside `:` would drop.
 * Pure: whether a name is a function's is injected.
 */

import { blankedLiterals } from "./percentOperator";
import { isCellReferenceName, isLogicalName } from "./boundNames";

const PERMITTED_CALLS = new Set(["LET", "IF", "IFS", "CHOOSE", "SWITCH", "IFERROR", "IFNA", "AND", "OR", "NOT", "TRUE", "FALSE"]);
const RANGE_OR_SHEET = /[:!]/;
const WRITTEN_NAME = /(?<![\w.$])[A-Za-z_\\][\w.]*/g;
const OPENS_CALL = /^\s*\(/;
// An operand's end, whitespace, then an operand's start: the intersection operator.
const INTERSECTION = /[\w$)}\]]\s+[\w$({]/;

/** Whether the name at `start` (`length` long) of `blanked` is permitted: a permitted call, or a bare cell, logical or
 *  name that is no function's (a bound name; a function handed by name may be called back). */
function isPermittedName(blanked: string, start: number, length: number, isFunctionName: (name: string) => boolean): boolean {
  const name = blanked.slice(start, start + length).toUpperCase();
  if (OPENS_CALL.test(blanked.slice(start + length))) return PERMITTED_CALLS.has(name);
  return isCellReferenceName(name) || isLogicalName(name) || !isFunctionName(name);
}

/** Whether the LET `text` may be read with its names written in place, as the header says. */
export function mayWriteLetInPlace(text: string, isFunctionName: (name: string) => boolean): boolean {
  const blanked = blankedLiterals(text);
  if (RANGE_OR_SHEET.test(blanked)) return false;
  return [...blanked.matchAll(WRITTEN_NAME)].every((match) => isPermittedName(blanked, match.index, match[0].length, isFunctionName));
}

/** Whether `formula` may hold an intersection: two operands with only whitespace between them, outside literals. */
export const mayIntersect = (formula: string): boolean => INTERSECTION.test(blankedLiterals(formula));
