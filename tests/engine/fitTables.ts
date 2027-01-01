// Numbers read out of a fit's spilled table, and their relative closeness to a reference.

import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";

/** The number at `row`, `column` of a fit's table, a failure showing the table's header row. */
export const fitNumberAt = (table: CellValue[][], row: number, column: number): number => {
  const value = table[row]?.[column];
  assert.equal(typeof value, "number", JSON.stringify(table[0]));
  return Number(value);
};

/** Closeness within a tolerance relative to the reference, `defaultTolerance` unless one is given. */
export const relativelyNear =
  (defaultTolerance: number) =>
  (value: number, reference: number, tolerance = defaultTolerance): boolean =>
    Math.abs(value - reference) <= tolerance * Math.abs(reference);
