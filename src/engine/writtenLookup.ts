/**
 * An exact lookup of a number decided from a sheet as written, reading nothing calculated: the lookup array must be one
 * row or column of the written rows holding only stored values, which no calculation or spill can change. Only a number
 * the engine holds as written, within the digits it keeps, is compared, so where XLOOKUP's exact search runs it finds
 * what is found here. Pure: the rows are given; each range is scanned at most once per `writtenLookupOf`, and the cells
 * scanned are bounded by a budget, past which a lookup is not decided here.
 */

import { rangeOrCellArea } from "./formulaRefs";
import type { CellArea } from "./cellArea";
import { EXCEL_COLUMNS, EXCEL_ROWS } from "./excelGrid";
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
// Bounds the cells one sheet calculation scans for these lookups, and so the time and the numbers held.
const MAX_SCANNED_CELLS = 1 << 18;
const UNQUALIFIED_REFERENCE = /^\$?[A-Z]+\$?\d+(?::\$?[A-Z]+\$?\d+)?$/i;

/** The number a cell as written holds, when the engine keeps it as written; else null. */
function storedNumber(cell: SourceCell | undefined): number | null {
  const value: unknown = isRecord(cell) ? cell["v"] : cell;
  return typeof value === "number" && Number(value.toPrecision(KEPT_DIGITS)) === value ? value : null;
}

/** Whether an area's corners lie on Excel's grid in reading order (rows and columns from 0). */
const isOrderedOnGrid = ({ firstRow, lastRow, firstCol, lastCol }: CellArea): boolean =>
  firstRow >= 0 && firstRow <= lastRow && lastRow < EXCEL_ROWS && firstCol >= 0 && firstCol <= lastCol && lastCol < EXCEL_COLUMNS;

/** The area of an unqualified reference that is one row or one column on the grid, the only shape XLOOKUP searches. */
function vectorArea(reference: string): CellArea | null {
  const area = UNQUALIFIED_REFERENCE.test(reference) ? rangeOrCellArea(reference) : null;
  const isVector = area !== null && (area.firstRow === area.lastRow || area.firstCol === area.lastCol);
  return isVector && isOrderedOnGrid(area) ? area : null;
}

/** One key for every spelling of an area. */
const areaKey = ({ firstRow, lastRow, firstCol, lastCol }: CellArea): string => `${firstRow},${lastRow},${firstCol},${lastCol}`;

const cellCount = (area: CellArea): number => (area.lastRow - area.firstRow + 1) * (area.lastCol - area.firstCol + 1);

/** The stored numbers of a row or column when every cell of it is a stored value, else null; stops at the first that is
 *  not, a cell missing from its row included. */
function storedNumbers(area: CellArea, rows: WrittenRows): ReadonlySet<number> | null {
  const numbers = new Set<number>();
  const down = area.firstCol === area.lastCol ? 1 : 0;
  const at = { step: 0 };
  while (at.step < cellCount(area)) {
    const cell = rows[area.firstRow + at.step * down]?.[area.firstCol + at.step * (1 - down)];
    if (!isStoredValueSource(cell)) return null;
    const number = storedNumber(cell);
    if (number !== null) numbers.add(number);
    at.step += 1;
  }
  return numbers;
}

/** Exact lookups over `rows`: each range scanned at most once, `maxScannedCells` cells in all; a range past what is left
 *  is not decided here, so its lookup is not taken as surely found. */
export function writtenLookupOf(rows: WrittenRows, maxScannedCells = MAX_SCANNED_CELLS): WrittenLookup {
  const held = new Map<string, ReadonlySet<number> | null>();
  const left = { cells: maxScannedCells };
  const numbersOf = (reference: string): ReadonlySet<number> | null => {
    const area = vectorArea(reference);
    const key = area === null ? "" : areaKey(area);
    if (area === null || held.has(key)) return held.get(key) ?? null;
    if (cellCount(area) > left.cells) return null;
    left.cells -= cellCount(area);
    held.set(key, storedNumbers(area, rows));
    return held.get(key) ?? null;
  };
  const numberAt = (reference: string): number | null => {
    const area = vectorArea(reference);
    return area !== null && cellCount(area) === 1 ? storedNumber(rows[area.firstRow]?.[area.firstCol]) : null;
  };
  return { numberAt, finds: (value, reference) => numbersOf(reference)?.has(value) === true };
}
