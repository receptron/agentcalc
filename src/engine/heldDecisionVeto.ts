/** Whether the cell being calculated may hold drawn decisions: not one whose formula, as written, may fail on a
 *  missing sheet ahead of a draw, which keeps main's reading in every part of it, LET bindings included. A cell
 *  calculated on the way has its own answer. */

import { catchUntold } from "./untoldCatchScope";

const cell = { holds: true };

/** `calculate`'s answer with decisions held in it only where `holds` and missing sheets caught only where `catches`
 *  (untoldCatchScope.ts), the enclosing cell's settings restored after; one frame per cell, as cells nest deep. */
export function withCellHolding<Answer>(holds: boolean, catches: boolean, calculate: () => Answer): Answer {
  const enclosing = cell.holds;
  const enclosingCatch = catchUntold(catches);
  cell.holds = holds;
  try {
    return calculate();
  } finally {
    cell.holds = enclosing;
    catchUntold(enclosingCatch);
  }
}

/** Whether a decision may be held here. */
export const mayHoldDecisions = (): boolean => cell.holds;
