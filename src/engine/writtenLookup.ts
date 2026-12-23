/**
 * An exact lookup of a number decided from a sheet as written, reading nothing calculated: the lookup array must lie in
 * the written rows and hold only stored values, which no calculation or spill can change. Only a number the engine holds
 * as written, within the digits it keeps, is compared, so where XLOOKUP's exact search runs it finds what is found here.
 * Pure: the rows are given; each reference is scanned once per lookup made with `writtenLookupOf`.
 */

import { rangeOrCellArea } from "./formulaRefs";
import { isAreaInGrid, reachOf, type CellArea } from "./cellArea";
import { isStoredValueSource } from "./rangeReading";
import { isRecord } from "./guards";
import type { SourceCell } from "./types";

type WrittenRows = readonly (readonly SourceCell[])[];

/** A sheet's written rows read for exact lookups: the number one cell holds, and whether a number is surely found. */
export interface WrittenLookup {
  readonly numberAt: (reference: string) => number | null;
  readonly finds: (value: number, reference: string) => boolean;
}

const KEPT_DIGITS = 15;
const UNQUALIFIED_REFERENCE = /^\$?[A-Z]+\$?\d+(?::\$?[A-Z]+\$?\d+)?$/i;

/** The number a cell as written holds, when the engine keeps it as written; else null. */
function storedNumber(cell: SourceCell | undefined): number | null {
  const value: unknown = isRecord(cell) ? cell["v"] : cell;
  return typeof value === "number" && Number(value.toPrecision(KEPT_DIGITS)) === value ? value : null;
}

/** The area of an unqualified reference inside the written rows, or null for any other reference. */
function writtenArea(reference: string, rows: WrittenRows): CellArea | null {
  const area = UNQUALIFIED_REFERENCE.test(reference) ? rangeOrCellArea(reference) : null;
  return area !== null && isAreaInGrid(area, reachOf(rows)) ? area : null;
}

/** The cells of an area inside the rows, row by row. */
const cellsOf = (area: CellArea, rows: WrittenRows): (SourceCell | undefined)[] =>
  rows.slice(area.firstRow, area.lastRow + 1).flatMap((row) => row.slice(area.firstCol, area.lastCol + 1));

/** The numbers a reference holds when every cell of it is a stored value, else null. */
function storedNumbers(reference: string, rows: WrittenRows): ReadonlySet<number> | null {
  const area = writtenArea(reference, rows);
  const cells = area === null ? [] : cellsOf(area, rows);
  if (area === null || !cells.every(isStoredValueSource)) return null;
  return new Set(cells.map(storedNumber).filter((value): value is number => value !== null));
}

/** Exact lookups over `rows`, each reference's numbers gathered once. */
export function writtenLookupOf(rows: WrittenRows): WrittenLookup {
  const numbersOf = new Map<string, ReadonlySet<number> | null>();
  const numbers = (reference: string): ReadonlySet<number> | null => {
    if (!numbersOf.has(reference)) numbersOf.set(reference, storedNumbers(reference, rows));
    return numbersOf.get(reference) ?? null;
  };
  const numberAt = (reference: string): number | null => {
    const area = writtenArea(reference, rows);
    const single = area !== null && area.firstRow === area.lastRow && area.firstCol === area.lastCol;
    return single ? storedNumber(rows[area.firstRow]?.[area.firstCol]) : null;
  };
  return { numberAt, finds: (value, reference) => numbers(reference)?.has(value) === true };
}
