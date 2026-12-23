// Checks shared by SURVREG's test files.

import assert from "node:assert/strict";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";

// The same maximum reached from different starts.
export const SAME_MAXIMUM = 1e-8;

// A sheet with nothing for a formula that takes all its data inline.
export const ALONE: StoredCellValue[][] = [[""]];

/** A number cell within tolerance of expected relative to expected itself, however small. */
export function nearRelative(cell: CellValue | undefined, expected: number, tolerance: number, label: string): void {
  assert.equal(typeof cell, "number", `${label} is ${String(cell)}`);
  const actual = Number(cell);
  assert.ok(Math.abs(actual - expected) <= tolerance * Math.abs(expected), `${label}: ${actual} vs ${expected}`);
}
