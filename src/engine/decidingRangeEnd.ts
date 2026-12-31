/**
 * Where a call ending a range stands so that the range is always read, and read as a range, by the choosing calls
 * around it: the range, its other end one A1-style cell and `:` touching both, is the whole first argument of an IF,
 * IFS, CHOOSE, SWITCH, IFERROR or IFNA, its name touching its bracket; that call is the whole formula or, the same way,
 * the whole first argument of another. A first argument is evaluated whatever the call decides, once the call is read
 * at all, so replacing the call by the cell it passes decides no branch that might not be taken; a call refused for its
 * argument count reads nothing, which the caller checks. Anything else (spaces, brackets, an operation, a sheet name, a
 * later argument, a reader around it) is refused, some safe forms with it.
 * Pure: reads literal-blanked formula text.
 */

import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";

const DECIDERS: ReadonlySet<string> = new Set(["IF", "IFS", "CHOOSE", "SWITCH", "IFERROR", "IFNA"]);
const CELL_BEFORE = /(?<![\w.$])\$?[A-Z]{1,3}\$?\d+$/i;
const CELL_AFTER = /^\$?[A-Z]{1,3}\$?\d+(?![\w.$(!])/i;
const NAME_BEFORE = /(?<![\w.$])[A-Z][\w.]*$/i;
const ENDS_ARGUMENT: ReadonlySet<string> = new Set([",", ")"]);

interface Span {
  start: number;
  end: number;
}

/** The range the call from `start` to `end` (exclusive) ends, with one cell on its other side; null for none. */
function rangeAround(blanked: string, start: number, end: number): Span | null {
  if (blanked[end] === ":") {
    const cell = CELL_AFTER.exec(blanked.slice(end + 1))?.[0];
    return cell === undefined ? null : { start, end: end + 1 + cell.length };
  }
  const cell = blanked[start - 1] === ":" ? CELL_BEFORE.exec(blanked.slice(0, start - 1))?.[0] : undefined;
  return cell === undefined ? null : { start: start - 1 - cell.length, end };
}

/** Whether `span` is the whole formula, a leading `=` aside. */
const isWholeFormula = (blanked: string, { start, end }: Span): boolean => (start === 0 || (start === 1 && blanked[0] === "=")) && end === blanked.length;

/** Whether `span` is the whole first argument of a choosing call that is itself always read (`isAlwaysRead`). */
function isFirstDecidingArgument(blanked: string, { start, end }: Span): boolean {
  const open = start - 1;
  if (blanked[open] !== "(" || !ENDS_ARGUMENT.has(blanked[end] ?? "")) return false;
  const name = NAME_BEFORE.exec(blanked.slice(0, open))?.[0];
  const close = closingBracket(blanked, open);
  if (name === undefined || !DECIDERS.has(name.toUpperCase()) || close === -1) return false;
  return isAlwaysRead(blanked, { start: open - name.length, end: close + 1 });
}

const isAlwaysRead = (blanked: string, span: Span): boolean => isWholeFormula(blanked, span) || isFirstDecidingArgument(blanked, span);

/** Whether the call from `start` to `end` (exclusive) of `formula` ends a range standing as the header says. */
export function endsInDecidingArgument(formula: string, start: number, end: number): boolean {
  const blanked = blankedLiterals(formula);
  const range = rangeAround(blanked, start, end);
  return range !== null && isFirstDecidingArgument(blanked, range);
}
