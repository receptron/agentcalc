/**
 * The cell's own formula as the evaluator reads it, rather than the text the cell holds: normalised by the calculator,
 * its literal unions written as their members' references (unionMemberReading.ts), so a reading nested in the cell's
 * calculation looks back at the formula it is part of.
 */
import type { CellCoordinates } from "./cellCoordinates";
import type { EvaluatorContext } from "./evaluatorContext";

// Keyed by the coordinates object the calculator pushes for one calculation of the cell, so it ends with it.
const readings = new WeakMap<CellCoordinates, string>();

/** Notes `read` as the formula `context`'s cell is read as, where it is the cell's root. */
export function noteOwnFormulaRead(read: string, context: EvaluatorContext): void {
  if (context.currentCell !== undefined && context.rootFormula?.trim() === read.trim()) readings.set(context.currentCell, read);
}

/** The formula `context`'s cell was read as at its root, or null when none was noted. */
export const ownFormulaRead = (context: EvaluatorContext): string | null =>
  context.currentCell === undefined ? null : (readings.get(context.currentCell) ?? null);
