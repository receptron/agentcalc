/**
 * An exact lookup of a number decided from a sheet as written, reading nothing calculated: the lookup array must be one
 * row or column of the written rows holding only stored values, which no calculation or spill can change. Only a number
 * the engine holds as written, within the digits it keeps, is compared, so where XLOOKUP's exact search runs it finds
 * what is found here. Pure: the rows are given; a range's numbers are reused while held, within a bound on what is held.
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
// Bounds what is held for reuse, one per range plus its numbers, and the numbers a scan gathers; the oldest go first.
const MAX_HELD_NUMBERS = 1 << 18;
const UNQUALIFIED_REFERENCE = /^\$?[A-Z]+\$?\d+(?::\$?[A-Z]+\$?\d+)?$/i;

/** A range's stored numbers, or null for a range that is not all stored values. */
type HeldNumbers = ReadonlySet<number> | null;

/** What one scan of a range found: whether every cell is a stored value, its numbers within the bound, and the value. */
interface Scan {
  valid: boolean;
  numbers: Set<number> | null;
  found: boolean;
}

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

/** The written area of a reference that is one row or one column, the only shape XLOOKUP searches; else null. */
function writtenVector(reference: string, rows: WrittenRows): CellArea | null {
  const area = writtenArea(reference, rows);
  return area !== null && (area.firstRow === area.lastRow || area.firstCol === area.lastCol) ? area : null;
}

/** The positions from `first` to `last`. */
const positions = (first: number, last: number): number[] => Array.from({ length: last - first + 1 }, (_at, at) => first + at);

/** Takes one cell into the scan; false, ending it, at a cell that is not a stored value (a missing one included). */
function scanCell(scan: Scan, cell: SourceCell | undefined, value: number, limit: number): boolean {
  if (!isStoredValueSource(cell)) return false;
  const number = storedNumber(cell);
  if (number === null) return true;
  scan.found ||= number === value;
  scan.numbers?.add(number);
  if ((scan.numbers?.size ?? 0) >= limit) scan.numbers = null;
  return true;
}

/** Scans a written row or column for `value`, stopping at the first cell that is not a stored value. */
function scanArea(area: CellArea, rows: WrittenRows, value: number, limit: number): Scan {
  const scan: Scan = { valid: true, numbers: new Set<number>(), found: false };
  scan.valid = positions(area.firstRow, area.lastRow).every((row) =>
    positions(area.firstCol, area.lastCol).every((col) => scanCell(scan, rows[row]?.[col], value, limit)),
  );
  return scan;
}

const heldSize = (numbers: HeldNumbers | undefined): number => (numbers?.size ?? 0) + 1;

/** Lets the oldest held go until `room` more fit within `limit`; the count held after. */
function makeRoom(held: Map<string, HeldNumbers>, count: number, room: number, limit: number): number {
  const left = { count };
  while (held.size > 0 && left.count + room > limit) {
    const [oldest] = held;
    if (oldest === undefined) break;
    held.delete(oldest[0]);
    left.count -= heldSize(oldest[1]);
  }
  return left.count;
}

/** Ranges' numbers held for reuse while all held stay within `limit`, the oldest let go first. */
function heldRanges(limit: number): { get: (reference: string) => HeldNumbers | undefined; keep: (reference: string, numbers: HeldNumbers) => void } {
  const held = new Map<string, HeldNumbers>();
  const count = { held: 0 };
  const keep = (reference: string, numbers: HeldNumbers): void => {
    if (heldSize(numbers) > limit) return;
    count.held = makeRoom(held, count.held, heldSize(numbers), limit) + heldSize(numbers);
    held.set(reference, numbers);
  };
  return { get: (reference) => held.get(reference), keep };
}

/** Exact lookups over `rows`; a range's numbers are reused while held, all held within `maxHeldNumbers`. */
export function writtenLookupOf(rows: WrittenRows, maxHeldNumbers = MAX_HELD_NUMBERS): WrittenLookup {
  const held = heldRanges(maxHeldNumbers);
  const finds = (value: number, reference: string): boolean => {
    const numbers = held.get(reference);
    if (numbers !== undefined) return numbers?.has(value) === true;
    const area = writtenVector(reference, rows);
    const scan = area === null ? null : scanArea(area, rows, value, maxHeldNumbers);
    if (scan === null || !scan.valid) held.keep(reference, null);
    else if (scan.numbers !== null) held.keep(reference, scan.numbers);
    return scan?.valid === true && scan.found;
  };
  const numberAt = (reference: string): number | null => {
    const area = writtenArea(reference, rows);
    const single = area !== null && area.firstRow === area.lastRow && area.firstCol === area.lastCol;
    return single ? storedNumber(rows[area.firstRow]?.[area.firstCol]) : null;
  };
  return { numberAt, finds };
}
