/**
 * An exact lookup of a number decided from a sheet as written, reading nothing calculated: the lookup array must lie in
 * the written rows and hold only stored values, which no calculation or spill can change. Only a number the engine holds
 * as written, within the digits it keeps, is compared, so where XLOOKUP's exact search runs it finds what is found here.
 * Pure: the rows are given; each reference is scanned once per `writtenLookupOf`, within a bound on the numbers kept.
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
// Bounds the numbers held for reuse, so many distinct ranges cannot hold memory past it; the oldest are let go first.
const MAX_HELD_NUMBERS = 1 << 18;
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

/** The cells of an area inside the rows, row by row, a missing one as undefined. */
const cellsOf = (area: CellArea, rows: WrittenRows): (SourceCell | undefined)[] =>
  Array.from({ length: area.lastRow - area.firstRow + 1 }, (_row, row) =>
    Array.from({ length: area.lastCol - area.firstCol + 1 }, (_col, col) => rows[area.firstRow + row]?.[area.firstCol + col]),
  ).flat();

/** The numbers a reference holds when every cell of it is a stored value, else null. */
function storedNumbers(reference: string, rows: WrittenRows): ReadonlySet<number> | null {
  const area = writtenArea(reference, rows);
  const cells = area === null ? [] : cellsOf(area, rows);
  if (area === null || !cells.every(isStoredValueSource)) return null;
  return new Set(cells.map(storedNumber).filter((value): value is number => value !== null));
}

type HeldNumbers = ReadonlySet<number> | null;

const heldSize = (numbers: HeldNumbers | undefined): number => (numbers?.size ?? 0) + 1;

/** Lets the oldest held numbers go until `room` more fit within `limit`; the count held after. */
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

/** A reference's numbers from `gather`, held for reuse while all held stay within `limit`. */
function heldNumbers(gather: (reference: string) => HeldNumbers, limit: number): (reference: string) => HeldNumbers {
  const held = new Map<string, HeldNumbers>();
  const count = { numbers: 0 };
  return (reference) => {
    if (held.has(reference)) return held.get(reference) ?? null;
    const numbers = gather(reference);
    if (heldSize(numbers) > limit) return numbers;
    count.numbers = makeRoom(held, count.numbers, heldSize(numbers), limit) + heldSize(numbers);
    held.set(reference, numbers);
    return numbers;
  };
}

/** Exact lookups over `rows`, each reference's numbers gathered once while they are held, at most `maxHeldNumbers`. */
export function writtenLookupOf(rows: WrittenRows, maxHeldNumbers = MAX_HELD_NUMBERS): WrittenLookup {
  const numbers = heldNumbers((reference) => storedNumbers(reference, rows), maxHeldNumbers);
  const numberAt = (reference: string): number | null => {
    const area = writtenArea(reference, rows);
    const single = area !== null && area.firstRow === area.lastRow && area.firstCol === area.lastCol;
    return single ? storedNumber(rows[area.firstRow]?.[area.firstCol]) : null;
  };
  return { numberAt, finds: (value, reference) => numbers(reference)?.has(value) === true };
}
