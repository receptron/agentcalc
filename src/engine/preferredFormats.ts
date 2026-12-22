// The preferred number formats FORMATNUMBER attached, one per formula cell: the last one attached while
// calculating the cell, as the outermost call attaches after reading its value; null is one removed.

import type { CellCoordinates } from "./cellCoordinates";

/** A record of the formats attached, the last per cell. */
export function newPreferredFormatRecord() {
  const attached = new Map<string, string | null>();
  const keyOf = (row: number, col: number): string => `${String(row)},${String(col)}`;
  return {
    attach: (cell: CellCoordinates | undefined, format: string | null): void => {
      if (cell) attached.set(keyOf(cell.row, cell.col), format);
    },
    /** The format last attached to the cell, or null for none. */
    at: (row: number, col: number): string | null => attached.get(keyOf(row, col)) ?? null,
  };
}
