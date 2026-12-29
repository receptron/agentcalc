/**
 * FILTER over reads answered row by row past the sheet (rowLocalExpression.ts): each read keeps its rows
 * above the sheet's end and a filler row standing for every row below. When the include filler keeps no
 * row, the rows below add nothing but the filler's place in the search for an error, so FILTER over the
 * kept rows and one filler row answers as FILTER over the whole. Only the rows kept are copied, once their
 * table's shape is let through (layoutRefusal.ts). Pure.
 */
import { includes } from "./array-functions-math";
import type { TableShape } from "../arrayExpression";
import type { SparseGrid } from "../sparseCells";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";

/** The refusal of the kept table's shape, or null to build it. */
export type KeptShapeRefusal = (shape: TableShape) => SpreadsheetError | null;

const heightOf = ({ size, columns }: SparseGrid): number => (columns === 0 ? 0 : size / columns);

const keptRowsOf = ({ values, columns }: SparseGrid): number => (columns === 0 ? 0 : values.length / columns);

/** Row `row` of a read: a kept row, else its filler row. */
const rowOf = (grid: SparseGrid, row: number): CellValue[] =>
  row < keptRowsOf(grid) ? grid.values.slice(row * grid.columns, (row + 1) * grid.columns) : [...(grid.fillers ?? [])];

/** The rows FILTER keeps by the include's kept flags, then its filler's: the first error, or the kept rows' indexes. */
function keptRows(include: SparseGrid, filler: CellValue): number[] | SpreadsheetError {
  const flags = [...include.values, filler].map(includes);
  const error = flags.find(isSpreadsheetErrorValue);
  return error ?? flags.flatMap((flag, row) => (flag === true ? [row] : []));
}

/** FILTER(array, include) over two reads of the same height, include one column wide, answered from
 *  their kept rows when the include filler keeps nothing; undefined when the whole must be read. */
export function filterRowLocal(
  array: SparseGrid,
  include: SparseGrid,
  refused: KeptShapeRefusal = () => null,
): CellArray | SpreadsheetError | null | undefined {
  const height = heightOf(array);
  const [filler] = include.fillers ?? [];
  if (include.columns !== 1 || array.columns === 0 || !array.fillers || filler === undefined || heightOf(include) !== height) return undefined;
  if (includes(filler) === true) return undefined;
  if (Math.max(keptRowsOf(array), keptRowsOf(include)) + 1 > height) return undefined;
  const rows = keptRows(include, filler);
  if (!Array.isArray(rows)) return rows;
  if (rows.length === 0) return null;
  return refused({ rows: rows.length, columns: array.columns }) ?? rows.map((row) => rowOf(array, row));
}
