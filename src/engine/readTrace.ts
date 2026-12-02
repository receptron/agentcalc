/**
 * What one calculation records about the formula cells it reads, across every sheet it opens, so
 * the cells that read each other round in a loop can be found once it is done.
 */
import { circularLoops } from "./circularLoops";
import type { CircularCell } from "./types";

export interface ReadTrace {
  /** The formula cells being calculated, on any sheet, innermost last. */
  stack: string[];
  /** Which formula cells each formula cell read. */
  reads: Map<string, Set<string>>;
  /** Each key's cell. */
  cells: Map<string, CircularCell>;
  /** The cells found on a loop by an earlier calculation: they answer #REF! without being calculated. */
  loopCells: ReadonlySet<string>;
}

/** A trace for one calculation. Given `earlier`, it adds to that one's reads, so the loops found
 *  are those of every calculation so far. */
export const newReadTrace = (loopCells: ReadonlySet<string> = new Set(), earlier?: ReadTrace): ReadTrace => ({
  stack: [],
  reads: earlier?.reads ?? new Map(),
  cells: earlier?.cells ?? new Map(),
  loopCells,
});

/** The key of a sheet's cell, unambiguous whatever the sheet is called. */
export function cellKey(trace: ReadTrace, cell: CircularCell): string {
  const key = JSON.stringify([cell.sheet, cell.row, cell.col]);
  if (!trace.cells.has(key)) trace.cells.set(key, cell);
  return key;
}

/** The formula cell being calculated read the formula cell `key`. */
export function noteRead(trace: ReadTrace, key: string): void {
  const reader = trace.stack.at(-1);
  if (reader === undefined) return;
  const read = trace.reads.get(reader) ?? new Set<string>();
  read.add(key);
  trace.reads.set(reader, read);
}

const sheetOrder = (sheets: readonly string[], sheet: string): number => {
  const index = sheets.indexOf(sheet);
  return index === -1 ? sheets.length : index;
};

/** Sheets in workbook order, then rows, then columns. */
const readingOrder =
  (sheets: readonly string[]) =>
  (a: CircularCell, b: CircularCell): number =>
    sheetOrder(sheets, a.sheet) - sheetOrder(sheets, b.sheet) || a.row - b.row || a.col - b.col;

/** The loops the trace's reads make, each one's cells in reading order, the loops by their first cell. */
export function tracedLoops(trace: ReadTrace, sheets: readonly string[]): CircularCell[][] {
  const order = readingOrder(sheets);
  const loops = circularLoops(trace.reads).map((keys) =>
    keys.flatMap((key) => {
      const cell = trace.cells.get(key);
      return cell ? [cell] : [];
    }),
  );
  return loops.map((cells) => [...cells].sort(order)).sort((a, b) => (a[0] && b[0] ? order(a[0], b[0]) : 0));
}
