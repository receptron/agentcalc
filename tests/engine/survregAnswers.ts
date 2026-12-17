// Checks shared by SURVREG's test files.

import assert from "node:assert/strict";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";

// The same maximum reached from different starts.
export const SAME_MAXIMUM = 1e-8;

// A sheet with nothing for a formula that takes all its data inline.
export const ALONE: StoredCellValue[][] = [[""]];

/** Within tolerance of expected: relative beyond 1, absolute below it. */
export const near = (actual: number, expected: number, tolerance: number, label: string): void =>
  assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${label}: ${actual} vs ${expected}`);

/** A number cell within tolerance of expected relative to expected itself, however small. */
export function nearRelative(cell: CellValue | undefined, expected: number, tolerance: number, label: string): void {
  assert.equal(typeof cell, "number", `${label} is ${String(cell)}`);
  const actual = Number(cell);
  assert.ok(Math.abs(actual - expected) <= tolerance * Math.abs(expected), `${label}: ${actual} vs ${expected}`);
}

export const numberAt = (table: CellValue[][], row: number, col: number): number => {
  const cell = table[row]?.[col];
  assert.equal(typeof cell, "number", `cell ${row},${col} is ${String(cell)}`);
  return typeof cell === "number" ? cell : Number.NaN;
};
