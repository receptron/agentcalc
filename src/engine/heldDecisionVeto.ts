/** Whether the cell being calculated may hold drawn decisions: not one whose formula, as written, may fail on a
 *  missing sheet ahead of a draw, which keeps main's reading in every part of it, LET bindings included. A cell
 *  calculated on the way has its own answer. */

const cell = { holds: true };

/** `calculate`'s answer with decisions held in it only where `holds`, the enclosing cell's answer restored after. */
export function withCellHolding<Answer>(holds: boolean, calculate: () => Answer): Answer {
  const enclosing = cell.holds;
  cell.holds = holds;
  try {
    return calculate();
  } finally {
    cell.holds = enclosing;
  }
}

/** Whether a decision may be held here. */
export const mayHoldDecisions = (): boolean => cell.holds;
