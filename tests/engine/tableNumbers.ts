// Reading numbers out of a spilled table and comparing them with a reference.

import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";

/** Within tolerance of expected: relative beyond 1, absolute below it. */
export const near = (actual: number, expected: number, tolerance: number, label: string): void =>
  assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${label}: ${actual} vs ${expected}`);

export const numberAt = (table: CellValue[][], row: number, col: number): number => {
  const cell = table[row]?.[col];
  assert.equal(typeof cell, "number", `cell ${row},${col} is ${String(cell)}`);
  return typeof cell === "number" ? cell : Number.NaN;
};

/** Whether `actual` is a number within tolerance of expected: relative beyond 1, absolute below it. */
export const isNear = (actual: unknown, expected: number, tolerance: number): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected));

export const expectNear = (actual: unknown, expected: number, tolerance: number, label: string): void =>
  assert.ok(isNear(actual, expected, tolerance), `${label}: ${String(actual)} vs ${expected}`);
