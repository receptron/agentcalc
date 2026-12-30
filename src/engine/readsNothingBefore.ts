/**
 * Whether a choice reads nothing before the operand at `place` in it: every word written before the operand is a logical
 * literal or the name of a call enclosing the operand. The choice taken element by element reads its operands, and its
 * own reading its arguments, in written order, so a value its decision took for the first thing either reads is read
 * in that order; a call closed before the operand, a name or a reference would be read again after it. Pure.
 */
import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";
import { formulaTokens } from "./formulaTokens";

const LOGICAL = /^(?:TRUE|FALSE)$/i;

export function readsNothingBefore(choice: string, place: number): boolean {
  const blanked = blankedLiterals(choice);
  const words = formulaTokens(blanked.slice(0, place)).reduce<{ at: number; starts: { at: number; text: string }[] }>(
    (walk, { kind, text }) => ({ at: walk.at + text.length, starts: kind === "word" ? [...walk.starts, { at: walk.at, text }] : walk.starts }),
    { at: 0, starts: [] },
  ).starts;
  return words.every(({ at, text }) => LOGICAL.test(text) || enclosesPlace(blanked, at + text.length, place));
}

/** Whether a bracket opens at `open` in `blanked` and closes at or after `place`, or never. */
function enclosesPlace(blanked: string, open: number, place: number): boolean {
  if (blanked[open] !== "(") return false;
  const close = closingBracket(blanked, open);
  return close < 0 || close >= place;
}
