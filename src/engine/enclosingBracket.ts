/**
 * The `(` enclosing a token, found by the scan back from it, with a memo of earlier answers the caller keeps for one
 * array: a scan reaching a token whose answer is known, every bracket between closed, takes that answer, so it never
 * reads more tokens than the plain scan. Pure apart from the memo passed in.
 */

import { isOther, type FormulaToken } from "./formulaTokens";

/** Answers found so far, by token index, and the highest index answered: a scan above it has nothing to look up. */
export interface EnclosingMemo {
  readonly answers: Map<number, number>;
  highest: number;
}

export const enclosingMemo = (): EnclosingMemo => ({ answers: new Map(), highest: -1 });

/** The index of the nearest `(` before `at` that no `)` between closes, or -1 at the top. `known` holds the answers
 *  found before and takes this one. */
export function scannedEnclosing(tokens: readonly FormulaToken[], at: number, known: EnclosingMemo): number {
  let depth = 0;
  for (let index = at - 1; index >= 0; index -= 1) {
    const reached = depth === 0 && index < known.highest ? known.answers.get(index + 1) : undefined;
    if (reached !== undefined) return remembered(known, at, reached);
    if (isOther(tokens[index], ")")) depth++;
    if (isOther(tokens[index], "(")) depth--;
    if (depth < 0) return remembered(known, at, index);
  }
  return remembered(known, at, -1);
}

function remembered(known: EnclosingMemo, at: number, enclosing: number): number {
  known.answers.set(at, enclosing);
  known.highest = Math.max(known.highest, at);
  return enclosing;
}
