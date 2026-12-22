/**
 * The `(` enclosing a token, found by the scan back from it, with a memo of earlier answers the caller keeps for one
 * array: a scan reaching a token whose answer is known, every bracket between closed, takes that answer, so it never
 * reads more tokens than the plain scan. Pure apart from the memo passed in.
 */

import { isOther, type FormulaToken } from "./formulaTokens";

/** Answers found so far, by token index, and those indices in ascending order: a scan walks a cursor down them, so it
 *  looks an answer up only at a token that has one. */
export interface EnclosingMemo {
  readonly answers: Map<number, number>;
  readonly positions: number[];
}

export const enclosingMemo = (): EnclosingMemo => ({ answers: new Map(), positions: [] });

/** The index of the nearest `(` before `at` that no `)` between closes, or -1 at the top. `known` holds the answers
 *  found before and takes this one. */
export function scannedEnclosing(tokens: readonly FormulaToken[], at: number, known: EnclosingMemo): number {
  const { positions } = known;
  let depth = 0;
  let cursor = positionsAtMost(positions, at) - 1;
  // The nearest answered index at or below the next lookup's, -1 when none is left; read only while the cursor is in range.
  let answered = cursor >= 0 ? (positions[cursor] ?? -1) : -1;
  for (let index = at - 1; index >= 0; index -= 1) {
    while (answered > index + 1) {
      cursor--;
      answered = cursor >= 0 ? (positions[cursor] ?? -1) : -1;
    }
    const reached = depth === 0 && answered === index + 1 ? known.answers.get(answered) : undefined;
    if (reached !== undefined) return remembered(known, at, reached);
    if (isOther(tokens[index], ")")) depth++;
    if (isOther(tokens[index], "(")) depth--;
    if (depth < 0) return remembered(known, at, index);
  }
  return remembered(known, at, -1);
}

/** How many of the ascending `positions` are at most `at`; at once for a query past them all, as chains come in order. */
function positionsAtMost(positions: readonly number[], at: number): number {
  if ((positions.at(-1) ?? -1) <= at) return positions.length;
  let low = 0;
  let high = positions.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((positions[middle] ?? 0) <= at) low = middle + 1;
    else high = middle;
  }
  return low;
}

function remembered(known: EnclosingMemo, at: number, enclosing: number): number {
  if (!known.answers.has(at)) known.positions.splice(positionsAtMost(known.positions, at), 0, at);
  known.answers.set(at, enclosing);
  return enclosing;
}
