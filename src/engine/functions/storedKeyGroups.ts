/**
 * Group keys from a reference too large to lay out, read as its stored cells (sparseCells.ts): the same groups
 * `keysPerPoint` and `groupedPoints` (series-groups-math.ts) make of the laid-out keys, without building a key of
 * the reference's full width for every point. Pure.
 */

import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { SparseGrid } from "../sparseCells";
import type { CellValue } from "../types";
import { cellIdentity } from "./array-functions-math";

/** Whether each point's key is a row (true) or a column (false) of the stored keys, as `keysPerPoint` decides for
 *  `count` points; #VALUE! for keys of another size. */
export function storedKeysByRow({ size, columns }: SparseGrid, count: number, isRow: boolean): boolean | SpreadsheetError {
  const height = columns === 0 ? 0 : size / columns;
  if (height === count && columns > 0 && (!isRow || count === 1)) return true;
  return isRow && height > 0 && columns === count ? false : VALUE_ERROR;
}

interface StoredKeyCell {
  point: number;
  offset: number;
  value: CellValue;
}

/** Each stored cell with the point whose key holds it and its offset in that key, in the order the keys read. */
function keyCells({ places, values, columns }: SparseGrid, byRow: boolean): StoredKeyCell[] {
  const cells = places.map((place, at) => {
    const [row, column] = [Math.floor(place / columns), place % columns];
    return byRow ? { point: row, offset: column, value: values[at] ?? "" } : { point: column, offset: row, value: values[at] ?? "" };
  });
  return byRow ? cells : cells.toSorted((a, b) => a.point - b.point || a.offset - b.offset);
}

/** Each point's key identity: its cells that are not blank, at their offsets; a key of blanks only is "[]". */
function keyIdentities(cells: readonly StoredKeyCell[], count: number): string[] {
  const parts = Array.from({ length: count }, (): string[] => []);
  cells.forEach(({ point, offset, value }) => {
    if (value !== "") parts[point]?.push(JSON.stringify([offset, cellIdentity(value)]));
  });
  return parts.map((part) => `[${part.join(",")}]`);
}

/** The points of each key, in the order the keys first appear, as `groupedPoints` groups the laid-out keys: the
 *  first error in the keys' reading order answers. */
export function storedKeyGroups(block: SparseGrid, byRow: boolean): number[][] | SpreadsheetError {
  const cells = keyCells(block, byRow);
  const failed = cells.find(({ value }) => isSpreadsheetErrorValue(value))?.value;
  if (isSpreadsheetErrorValue(failed)) return failed;
  const count = byRow ? (block.columns === 0 ? 0 : block.size / block.columns) : block.columns;
  const groups = new Map<string, number[]>();
  keyIdentities(cells, count).forEach((identity, point) => {
    const group = groups.get(identity);
    if (group) group.push(point);
    else groups.set(identity, [point]);
  });
  return [...groups.values()];
}
