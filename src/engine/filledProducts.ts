/**
 * SUMPRODUCT over sparse reads whose unkept places hold a column's filler rather than a blank cell (an
 * expression answered row by row past the sheet, rowLocalExpression.ts). The sum is added as a dense read
 * adds it — each row's products in column order from 0, then the rows in order — but a row no grid keeps a
 * place in has the same sum as every other such row, worked out once and added once per row. Pure.
 */
import { numberIn, sameShape, sumOfSparseProducts } from "./sparseProducts";
import { unitedPlaces, type SparseGrid } from "./sparseCells";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "./spreadsheet-errors";
import type { CellValue } from "./types";

const fillerAt = (grid: SparseGrid, place: number): CellValue => grid.fillers?.[place % grid.columns] ?? "";

/** The cell at each place of a grid: a kept one, else its column's filler. */
function filledCellAt(grid: SparseGrid): (place: number) => CellValue {
  const kept = new Map(grid.places.map((place, index) => [place, grid.values[index] ?? ""]));
  return (place) => (kept.has(place) ? (kept.get(place) ?? "") : fillerAt(grid, place));
}

/** The first place of column `column` the grid does not keep. */
function firstUnkeptIn(grid: SparseGrid, column: number, kept: ReadonlySet<number>): number | undefined {
  const rows = grid.size / grid.columns;
  const candidates = Array.from({ length: Math.min(rows, kept.size + 1) }, (_, row) => row * grid.columns + column);
  return candidates.find((place) => !kept.has(place));
}

/** The grid's first error in reading order, a filler that is an error standing at its column's first unkept place. */
function firstErrorIn(grid: SparseGrid): SpreadsheetError | undefined {
  const kept = new Set(grid.places);
  const fillerPlaces = (grid.fillers ?? []).flatMap((filler, column) => (isSpreadsheetErrorValue(filler) ? [firstUnkeptIn(grid, column, kept)] : []));
  const keptPlaces = grid.places.filter((_place, index) => isSpreadsheetErrorValue(grid.values[index]));
  const first = Math.min(...[...keptPlaces, ...fillerPlaces].filter((place): place is number => place !== undefined));
  const cell = Number.isFinite(first) ? filledCellAt(grid)(first) : undefined;
  return isSpreadsheetErrorValue(cell) ? cell : undefined;
}

/** Adds `rowSum` to `sum` once for each of `count` rows, as a dense read adds them one by one. */
function addedRows(sum: number, rowSum: number, count: number): number {
  const total = { sum };
  // Adding +0 to a sum that started at +0 leaves it as it is.
  if (rowSum !== 0) Array.from({ length: count }).forEach(() => (total.sum += rowSum));
  return total.sum;
}

/** The sum over a grid of `rows` rows in reading order: the rows holding a kept place summed column by
 *  column, every other row adding `unkeptRowSum`. */
function sumInReadingOrder(keptRows: readonly number[], rows: number, rowSumAt: (row: number) => number, unkeptRowSum: number): number {
  const reached = keptRows.reduce(({ sum, next }, row) => ({ sum: addedRows(sum, unkeptRowSum, row - next) + rowSumAt(row), next: row + 1 }), {
    sum: 0,
    next: 0,
  });
  return addedRows(reached.sum, unkeptRowSum, rows - reached.next);
}

/** SUMPRODUCT over grids some of which have fillers, added in the order a dense read adds the products. */
export function sumOfFilledProducts(grids: readonly SparseGrid[]): number | SpreadsheetError {
  if (!grids.some(({ fillers }) => fillers !== undefined)) return sumOfSparseProducts(grids);
  if (!sameShape(grids)) return VALUE_ERROR;
  const error = grids.map(firstErrorIn).find((found) => found !== undefined);
  if (error) return error;
  const readers = grids.map(filledCellAt);
  const productAt = (place: number): number => readers.reduce((product, at) => product * numberIn(at(place)), 1);
  const { size, columns } = grids[0] ?? { size: 0, columns: 1 };
  const columnIndexes = Array.from({ length: columns }, (_, column) => column);
  const rowSumAt = (row: number): number => columnIndexes.reduce((rowSum, column) => rowSum + productAt(row * columns + column), 0);
  const fillerProduct = (column: number): number => grids.reduce((product, grid) => product * numberIn(fillerAt(grid, column)), 1);
  const unkeptRowSum = columnIndexes.reduce((rowSum, column) => rowSum + fillerProduct(column), 0);
  const keptRows = [...new Set(unitedPlaces(grids.map(({ places }) => places)).map((place) => Math.floor(place / columns)))];
  return columns === 0 ? 0 : sumInReadingOrder(keptRows, size / columns, rowSumAt, unkeptRowSum);
}
