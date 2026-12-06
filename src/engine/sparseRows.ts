/**
 * A sparse read of a range (sparseCells.ts) put back in rows: the rows from the first to the last one
 * holding a kept cell, each as long as its last kept cell, a place between kept cells blank (""). Every
 * cell past them is blank. Pure.
 */
import type { SparseGrid } from "./sparseCells";
import type { CellValue } from "./types";

/** How many rows the range has. */
export const rowCountOf = ({ size, columns }: SparseGrid): number => (columns > 0 ? size / columns : 0);

/** The kept cells in their rows; a row past the last one holding a kept cell is left out. */
export function rowsOfSparse({ places, values, columns }: SparseGrid): CellValue[][] {
  const lastPlace = places.at(-1);
  if (lastPlace === undefined || columns <= 0) return [];
  const rows = Array.from({ length: Math.floor(lastPlace / columns) + 1 }, (): CellValue[] => []);
  places.forEach((place, index) => {
    const row = rows[Math.floor(place / columns)] ?? [];
    const column = place % columns;
    while (row.length < column) row.push("");
    row.push(values[index] ?? "");
  });
  return rows;
}
