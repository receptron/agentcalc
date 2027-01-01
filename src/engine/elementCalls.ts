/**
 * Whether the formula in a cell is calculating a call lifted over arrays element by element, where each element's call
 * is calculated anew from the same text. A cell being calculated is a fresh object each time, so the depth starts
 * again with every calculation.
 */
import type { CellCoordinates } from "./cellCoordinates";

const depths = new WeakMap<CellCoordinates, number>();

/** Whether the formula in `cell` is inside a call calculated element by element (`byElements`). */
export const insideElements = (cell: CellCoordinates | undefined): boolean => cell !== undefined && (depths.get(cell) ?? 0) > 0;

/** `calculate`, run as the elements of a lifted call in `cell`. */
export function byElements<T>(cell: CellCoordinates | undefined, calculate: () => T): T {
  enterElements(cell);
  try {
    return calculate();
  } finally {
    leaveElements(cell);
  }
}

/** Opens the elements of a lifted call in `cell`, for a caller that calculates them in its own frame; `leaveElements` closes them. */
export function enterElements(cell: CellCoordinates | undefined): void {
  if (cell !== undefined) depths.set(cell, (depths.get(cell) ?? 0) + 1);
}

/** Closes what `enterElements` opened. */
export function leaveElements(cell: CellCoordinates | undefined): void {
  if (cell !== undefined) depths.set(cell, (depths.get(cell) ?? 1) - 1);
}
