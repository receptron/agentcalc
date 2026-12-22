/**
 * The `(` enclosing a token, found by the scan back from it, with a memo of earlier answers the caller keeps for one
 * array: a scan reaching a token whose answer is known, every bracket between closed, takes that answer, so it never
 * reads more tokens than the plain scan. Pure apart from the memo passed in.
 */

import { isOther, type FormulaToken } from "./formulaTokens";

/** The index of the nearest `(` before `at` that no `)` between closes, or -1 at the top. `known` holds the answers
 *  found before, by index, and takes this one. */
export function scannedEnclosing(tokens: readonly FormulaToken[], at: number, known: Map<number, number>): number {
  let depth = 0;
  for (let index = at - 1; index >= 0; index -= 1) {
    const reached = depth === 0 ? known.get(index + 1) : undefined;
    if (reached !== undefined) return remembered(known, at, reached);
    if (isOther(tokens[index], ")")) depth++;
    if (isOther(tokens[index], "(")) depth--;
    if (depth < 0) return remembered(known, at, index);
  }
  return remembered(known, at, -1);
}

const remembered = (known: Map<number, number>, at: number, enclosing: number): number => {
  known.set(at, enclosing);
  return enclosing;
};
