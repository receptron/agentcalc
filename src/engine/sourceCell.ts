import type { SpreadsheetCell, StoredCellValue, SourceCell } from "./types";

/** `cell` holding `v` instead, its other parts kept; a plain value or a blank becomes a cell of `v` alone. */
export const withCellValue = (cell: SourceCell | undefined, v: StoredCellValue): SpreadsheetCell =>
  typeof cell === "object" && cell !== null ? { ...cell, v } : { v };
