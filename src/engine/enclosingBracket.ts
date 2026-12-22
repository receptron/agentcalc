/**
 * The `(` enclosing a token, found by the scan back from it, with a memo of earlier answers the caller keeps for one
 * array: a scan reaching a token whose answer is known, every bracket between closed, takes that answer, so it never
 * reads more tokens than the plain scan. Pure apart from the memo passed in.
 */

import { isOther, type FormulaToken } from "./formulaTokens";

/** Answers found so far, by token index, and those indices in ascending order: a scan keeps a cursor on the nearest one
 *  while it stands at depth zero, so it looks an answer up only at a token that has one. */
export interface EnclosingMemo {
  readonly answers: Map<number, number>;
  readonly positions: number[];
}

export const enclosingMemo = (): EnclosingMemo => ({ answers: new Map(), positions: [] });

/** The index of the nearest `(` before `at` that no `)` between closes, or -1 at the top. `known` holds the answers
 *  found before and takes this one. */
export function scannedEnclosing(tokens: readonly FormulaToken[], at: number, known: EnclosingMemo): number {
  const { positions } = known;
  // A cursor on the nearest answered index at or below the next lookup's: placed by a search when the scan comes back
  // out of a group, then stepped one position a token, so answers inside a passed group are never visited.
  let cursor = -1;
  let answered = -1;
  let placed = false;
  for (let index = at - 1; index >= 0; index -= 1) {
    if (!placed || answered > index + 1) {
      cursor = placed ? cursor - 1 : positionsAtMost(positions, index + 1) - 1;
      answered = cursor >= 0 ? (positions[cursor] ?? -1) : -1;
      placed = true;
    }
    const reached = answered === index + 1 ? known.answers.get(index + 1) : undefined;
    if (reached !== undefined) return remembered(known, at, reached);
    if (isOther(tokens[index], "(")) return remembered(known, at, index);
    if (isOther(tokens[index], ")")) {
      index = groupOpening(tokens, index);
      if (index === -1) return remembered(known, at, -1);
      placed = false;
    }
  }
  return remembered(known, at, -1);
}

/** The `(` that the `)` at `close` closes, scanning back, or -1 when none does. */
function groupOpening(tokens: readonly FormulaToken[], close: number): number {
  let depth = 0;
  for (let index = close; index >= 0; index -= 1) {
    if (isOther(tokens[index], ")")) depth++;
    if (isOther(tokens[index], "(")) depth--;
    if (depth === 0) return index;
  }
  return -1;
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
