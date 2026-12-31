/**
 * How far into a choice nothing is read: an operand at a place up to `lastUnreadPlace` has, written before it, only
 * logical literals (not `TRUE()`, a call), operators, other literals and the names of calls enclosing it. The choice taken element by element
 * reads its operands, and its own reading its arguments, in written order, so a value its decision took for the first
 * thing either reads is read in that order; a call closed before the operand, a name or a reference would be read again
 * after it. One pass over the choice. Pure.
 */
import { blankedLiterals } from "./percentOperator";
import { closingBrackets } from "./referenceCalls";
import { formulaTokens } from "./formulaTokens";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

const LOGICAL = /^(?:TRUE|FALSE)$/i;

/** The last place in `choice` before which nothing is read; past it a closed call, a name or a reference stands. */
export function lastUnreadPlace(choice: string): number {
  const blanked = blankedLiterals(choice);
  const closes = closingBrackets(blanked);
  const end = { at: 0, last: Number.POSITIVE_INFINITY };
  formulaTokens(blanked, SPREADSHEET_ERRORS).forEach(({ kind, text }) => {
    const literal = LOGICAL.test(text) && blanked[end.at + text.length] !== "(";
    if (kind === "word" && !literal) end.last = Math.min(end.last, readFrom(blanked, closes, end.at, text.length));
    end.at += text.length;
  });
  return end.last;
}

/** The last place a word at `at` leaves unread: the end of the call it names, or the word's own start. */
function readFrom(blanked: string, closes: readonly number[], at: number, length: number): number {
  const open = at + length;
  if (blanked[open] !== "(") return at;
  const close = closes[open] ?? -1;
  return close < 0 ? Number.POSITIVE_INFINITY : close;
}
