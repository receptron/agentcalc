/**
 * FILTER over reads answered row by row past the sheet (rowLocalExpression.ts): each read keeps its rows
 * above the sheet's end and a filler row standing for every row below. When the include filler keeps no
 * row, the rows below add nothing but the filler's place in the search for an error, so FILTER over the
 * kept rows and one filler row answers as FILTER over the whole. Pure.
 */
import { filterTable, includes } from "./array-functions-math";
import type { SparseGrid } from "../sparseCells";
import type { SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";

const heightOf = ({ size, columns }: SparseGrid): number => (columns === 0 ? 0 : size / columns);

const keptRowsOf = ({ values, columns }: SparseGrid): number => (columns === 0 ? 0 : values.length / columns);

/** The first `count` rows of a read: its kept rows, then its filler row repeated. */
function leadingRows(grid: SparseGrid, count: number): CellValue[][] {
  const kept = keptRowsOf(grid);
  return Array.from({ length: count }, (_, row) => (row < kept ? grid.values.slice(row * grid.columns, (row + 1) * grid.columns) : [...(grid.fillers ?? [])]));
}

/** FILTER(array, include) over two reads of the same height, include one column wide, answered from
 *  their kept rows when the include filler keeps nothing; undefined when the whole must be read. */
export function filterRowLocal(array: SparseGrid, include: SparseGrid): CellArray | SpreadsheetError | null | undefined {
  const height = heightOf(array);
  const [filler] = include.fillers ?? [];
  if (include.columns !== 1 || array.columns === 0 || !array.fillers || filler === undefined || heightOf(include) !== height) return undefined;
  if (includes(filler) === true) return undefined;
  const leading = Math.max(keptRowsOf(array), keptRowsOf(include)) + 1;
  return leading > height ? undefined : filterTable(leadingRows(array, leading), leadingRows(include, leading));
}
