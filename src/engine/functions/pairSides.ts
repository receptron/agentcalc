/**
 * One side of a pairing (CORREL, SLOPE, the covariances…) as its stored cells: a reference too large to lay out is
 * kept as the cells it stores (sparseCells.ts), so a huge blank reference is paired without laying out its places;
 * any other argument is read whole, as before.
 */

import type { FunctionContext } from "../registry";
import { denseCells, type SparseCells, type SparseGrid } from "../sparseCells";
import type { CellValue } from "../types";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { numericPairs, storedNumericPairs } from "./analysis-math";
import type { NumericPairs } from "./numericPairs";
import { gridUnlessOversized } from "./oversizedBlock";
import { referenceSize } from "./table-args";

/** The stored cells of a reference too large to lay out; null for any other argument. */
export function oversizedCells(arg: string, context: FunctionContext): SparseGrid | null {
  const trimmed = arg.trim();
  const block = gridUnlessOversized(
    referenceSize(trimmed),
    () => context.getSparseRangeValues?.(trimmed),
    () => [],
  );
  return Array.isArray(block) ? null : block;
}

/** A side as `readRaw` reads it, or the stored cells of a reference too large to lay out. */
export type PairSide = CellValue[] | SparseGrid;

/** `arg` as `readRaw` reads it, except a reference too large to lay out, kept as its stored cells. */
export const pairSide = (arg: string, context: FunctionContext, readRaw: (arg: string) => CellValue[]): PairSide =>
  oversizedCells(arg, context) ?? readRaw(arg);

/** Two sides paired by position: lists read whole as `numericPairs` pairs them after the first error in either, and a
 *  side kept as its stored cells through `storedNumericPairs`, so a laid-out list is never copied place by place. */
export function pairedSides(ys: PairSide, xs: PairSide): NumericPairs | SpreadsheetError {
  if (Array.isArray(ys) && Array.isArray(xs)) return [...ys, ...xs].find(isSpreadsheetErrorValue) ?? numericPairs(ys, xs);
  const stored = (side: PairSide): SparseCells => (Array.isArray(side) ? denseCells(side) : side);
  return storedNumericPairs(stored(ys), stored(xs));
}
