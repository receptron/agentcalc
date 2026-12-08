/**
 * SUMPRODUCT over sparse reads whose unkept places hold a column's filler rather than a blank cell (an
 * expression answered row by row past the sheet, rowLocalExpression.ts). The kept places are summed as
 * sumOfSparseProducts sums them; every unkept place of a column adds the product of the fillers there.
 * Added in one step, those products give the sum a dense read gives only when no addition rounds: every
 * product a whole number and the total of their sizes within the integers a double holds exactly.
 * Otherwise the answer is null and the caller reads densely. Pure.
 */
import { numberIn, sameShape, sumByRows, sumOfSparseProducts } from "./sparseProducts";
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

/** How many places of each column no grid keeps. */
const unkeptPerColumn = (kept: readonly number[], size: number, columns: number): number[] =>
  kept.reduce(
    (counts, place) => counts.with(place % columns, (counts[place % columns] ?? 0) - 1),
    Array.from({ length: columns }, () => size / columns),
  );

/** The sum of the products when no addition can round: every product whole and their sizes' total exact. */
function exactSum(keptProducts: readonly number[], fillerTerms: readonly { count: number; product: number }[]): number | null {
  const products = [...keptProducts, ...fillerTerms.map(({ product }) => product)];
  const sizes =
    keptProducts.reduce((total, product) => total + Math.abs(product), 0) +
    fillerTerms.reduce((total, { count, product }) => total + count * Math.abs(product), 0);
  if (!products.every(Number.isInteger) || sizes > Number.MAX_SAFE_INTEGER) return null;
  return keptProducts.reduce((sum, product) => sum + product, 0) + fillerTerms.reduce((sum, { count, product }) => sum + count * product, 0);
}

/** SUMPRODUCT over grids some of which have fillers; null when the sum cannot be given exactly as a dense read gives it. */
export function sumOfFilledProducts(grids: readonly SparseGrid[]): number | SpreadsheetError | null {
  if (!grids.some(({ fillers }) => fillers !== undefined)) return sumOfSparseProducts(grids);
  if (!sameShape(grids)) return VALUE_ERROR;
  const error = grids.map(firstErrorIn).find((found) => found !== undefined);
  if (error) return error;
  const readers = grids.map(filledCellAt);
  const productAt = (place: number): number => readers.reduce((product, at) => product * numberIn(at(place)), 1);
  const { size, columns } = grids[0] ?? { size: 0, columns: 1 };
  const kept = unitedPlaces(grids.map(({ places }) => places));
  const fillerProduct = (column: number): number => grids.reduce((product, grid) => product * numberIn(fillerAt(grid, column)), 1);
  const fillerTerms = unkeptPerColumn(kept, size, columns)
    .map((count, column) => ({ count, product: fillerProduct(column) }))
    .filter(({ count, product }) => count > 0 && product !== 0);
  if (fillerTerms.length === 0) return sumByRows(kept, columns, productAt);
  return exactSum(kept.map(productAt), fillerTerms);
}
