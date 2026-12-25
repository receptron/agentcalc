/**
 * One side of a pairing (CORREL, SLOPE, the covariances…) as its stored cells: a reference too large to lay out is
 * kept as the cells it stores (sparseCells.ts), so a huge blank reference is paired without laying out its places;
 * any other argument is read whole, as before.
 */

import type { FunctionContext } from "../registry";
import { denseCells, type SparseCells, type SparseGrid } from "../sparseCells";
import type { CellValue } from "../types";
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

/** `arg` as `readRaw` reads it, each value at its own place, except a reference too large to lay out. */
export const pairSideCells = (arg: string, context: FunctionContext, readRaw: (arg: string) => CellValue[]): SparseCells =>
  oversizedCells(arg, context) ?? denseCells(readRaw(arg));
