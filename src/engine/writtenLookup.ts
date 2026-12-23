/**
 * An exact lookup of a number decided from a sheet as written, reading nothing calculated: the lookup array must lie in
 * the written rows and hold only stored values, which no calculation or spill can change. Only a number the engine holds
 * as written, within the digits it keeps, is compared, so a find here is a find for XLOOKUP's own exact search.
 * Pure: the rows are given.
 */

import { rangeOrCellArea } from "./formulaRefs";
import { areaCells, isAreaInGrid, reachOf } from "./cellArea";
import { isStoredValueSource } from "./rangeReading";
import { isRecord } from "./guards";
import type { SourceCell } from "./types";

type WrittenRows = readonly (readonly SourceCell[])[];

const KEPT_DIGITS = 15;
const UNQUALIFIED_REFERENCE = /^\$?[A-Z]+\$?\d+(?::\$?[A-Z]+\$?\d+)?$/i;

/** The number a cell as written holds, when the engine keeps it as written; else null. */
function storedNumber(cell: SourceCell | undefined): number | null {
  const value: unknown = isRecord(cell) ? cell["v"] : cell;
  return typeof value === "number" && Number(value.toPrecision(KEPT_DIGITS)) === value ? value : null;
}

/** The cells of an unqualified reference inside the written rows, or null for any other reference. */
function writtenCells(reference: string, rows: WrittenRows): (SourceCell | undefined)[] | null {
  const area = UNQUALIFIED_REFERENCE.test(reference) ? rangeOrCellArea(reference) : null;
  if (area === null || !isAreaInGrid(area, reachOf(rows))) return null;
  return areaCells(area).map(({ row, col }) => rows[row]?.[col]);
}

/** The number one unqualified written cell holds as written, or null. */
export function writtenNumberAt(reference: string, rows: WrittenRows): number | null {
  const cells = writtenCells(reference, rows);
  return cells?.length === 1 ? storedNumber(cells[0]) : null;
}

/** Whether `value` is surely found in `reference`: every cell a stored value, one of them the number itself. */
export function findsWrittenNumber(value: number, reference: string, rows: WrittenRows): boolean {
  const cells = writtenCells(reference, rows);
  return cells !== null && cells.every(isStoredValueSource) && cells.some((cell) => storedNumber(cell) === value);
}
