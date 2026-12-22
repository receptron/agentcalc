/**
 * How many random calls each cell's formula has made in this calculation. A cell being calculated is a fresh
 * object each time, so the count starts again with every calculation.
 */
import type { CellCoordinates } from "./cellCoordinates";

const callsMade = new WeakMap<CellCoordinates, number>();

/** How many random calls the formula being calculated has made before this one, counting this one. A formula
 *  calculated outside a cell has nowhere to keep a count, so each of its calls is the first: it never changes. */
export function callsBefore(cell: CellCoordinates | undefined): number {
  if (!cell) return 0;
  const made = callsMade.get(cell) ?? 0;
  callsMade.set(cell, made + 1);
  return made;
}

/** How many random calls the formula being calculated in `cell` has made so far. */
export const randomCallsMade = (cell: CellCoordinates | undefined): number => (cell ? (callsMade.get(cell) ?? 0) : 0);
