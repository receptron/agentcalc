/**
 * SUMPRODUCT and the pairing sums over sparse reads (sparseCells.ts): a range reaching past the sheet is
 * its cells inside it, every other place blank. A blank place adds a product of +0 and makes no numeric
 * pair, so only the places some read keeps a cell at are visited, in reading order. Pure.
 */
import type { SparseCells, SparseGrid } from "./sparseCells";
import { cellAt, unitedPlaces } from "./sparseCells";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "./spreadsheet-errors";
import type { CellValue } from "./types";

/** A table read whole as a SparseGrid keeping every place; null when its rows differ in length. */
export function gridOfTable(table: readonly (readonly CellValue[])[]): SparseGrid | null {
  const columns = table[0]?.length ?? 0;
  if (!table.every((row) => row.length === columns)) return null;
  const values = table.flat();
  return { size: values.length, columns, places: values.map((_value, place) => place), values };
}

export const sameShape = (grids: readonly SparseGrid[]): boolean => {
  const [first] = grids;
  return grids.every(({ size, columns }) => size === first?.size && columns === first.columns);
};

/** The first error cell of the reads, in order. */
export const firstErrorOf = (reads: readonly SparseCells[]): SpreadsheetError | undefined => reads.flatMap((read) => read.values).find(isSpreadsheetErrorValue);

export const numberIn = (cell: CellValue): number => (typeof cell === "number" ? cell : 0);

/** The sum of the row sums, each row's products added in column order. */
function sumByRows(places: readonly number[], columns: number, productAt: (place: number) => number): number {
  const rowSums = new Map<number, number>();
  places.forEach((place) => {
    const row = Math.floor(place / columns);
    rowSums.set(row, (rowSums.get(row) ?? 0) + productAt(place));
  });
  return [...rowSums.values()].reduce((sum, rowSum) => sum + rowSum, 0);
}

/**
 * SUMPRODUCT over sparse reads: #VALUE! when the shapes differ, else the first error cell in argument
 * order, else the sum over every place of the product of the cells there (a cell that is not a number
 * counts as 0). A place no read keeps would add +0, which leaves the sum as it is.
 */
export function sumOfSparseProducts(grids: readonly SparseGrid[]): number | SpreadsheetError {
  if (!sameShape(grids)) return VALUE_ERROR;
  const error = firstErrorOf(grids);
  if (error) return error;
  const readers = grids.map(cellAt);
  const productAt = (place: number): number => readers.reduce((product, at) => product * numberIn(at(place)), 1);
  return sumByRows(unitedPlaces(grids.map(({ places }) => places)), grids[0]?.columns ?? 1, productAt);
}

/** The cells of both reads at the places the first keeps, in order: every pair that can hold a number
 *  on both sides. */
export function keptPairs(first: SparseCells, second: SparseCells): [CellValue[], CellValue[]] {
  return [[...first.values], first.places.map(placeReader(second))];
}

/** The cell at each place; a read keeping every place is indexed, as a Map of its places can pass V8's size limit. */
const placeReader = (cells: SparseCells): ((place: number) => CellValue) =>
  cells.places.length === cells.size ? (place) => cells.values[place] ?? "" : cellAt(cells);
