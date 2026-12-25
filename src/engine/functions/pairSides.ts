/**
 * One side of a pairing (CORREL, SLOPE, the covariances…) as its stored cells: a reference too large to lay out is
 * kept as the cells it stores (sparseCells.ts), so a huge blank reference is paired without laying out its places;
 * any other argument is read whole, as before.
 */

import type { FunctionContext } from "../registry";
import { denseCells, type SparseCells, type SparseGrid } from "../sparseCells";
import type { CellValue } from "../types";
import { isSpreadsheetErrorValue, NA_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { numericPairs } from "./analysis-math";
import { keptPairs } from "../sparseProducts";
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

const valuesOf = (side: PairSide): readonly CellValue[] => (Array.isArray(side) ? side : side.values);
const sizeOf = (side: PairSide): number => (Array.isArray(side) ? side.length : side.size);
const storedOf = (side: PairSide): SparseCells => (Array.isArray(side) ? denseCells(side) : side);

/** Two sides paired by position, read in place: the first error cell in either, then #N/A for different sizes, then
 *  the numeric pairs. Only a stored side is paired through its places; a laid-out side is wrapped only beside a
 *  stored side of its size. */
export function pairedSides(ys: PairSide, xs: PairSide): NumericPairs | SpreadsheetError {
  const failed = valuesOf(ys).find(isSpreadsheetErrorValue) ?? valuesOf(xs).find(isSpreadsheetErrorValue);
  if (failed !== undefined) return failed;
  if (sizeOf(ys) !== sizeOf(xs)) return NA_ERROR;
  return Array.isArray(ys) && Array.isArray(xs) ? numericPairs(ys, xs) : numericPairs(...keptPairs(storedOf(ys), storedOf(xs)));
}
