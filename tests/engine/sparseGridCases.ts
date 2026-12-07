// Sparse grids written out by their kept places, for the tests of what reads them.

import type { SparseGrid } from "../../src/engine/sparseCells.ts";
import type { CellValue } from "../../src/engine/types.ts";

/** A sparse grid `columns` wide and `rows` tall keeping only the listed places' values. */
export const grid = (columns: number, rows: number, kept: [number, CellValue][]): SparseGrid => ({
  size: columns * rows,
  columns,
  places: kept.map(([place]) => place),
  values: kept.map(([, value]) => value),
});
