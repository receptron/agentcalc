// The scipy and PyWavelets signal suites' shared reading of a case and of an answer: a case is named by its
// function, its series written down columns from A1, and each answer column checked against its largest magnitude.

import assert from "node:assert/strict";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";

export interface FunctionCase {
  function: string;
  [key: string]: unknown;
}

export const isFunctionCase = (value: unknown): value is FunctionCase =>
  typeof value === "object" && value !== null && "function" in value && typeof value.function === "string";
export const numbers = (value: unknown): number[] => (Array.isArray(value) ? value.filter((item): item is number => typeof item === "number") : []);
export const recordOf = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? Object.fromEntries(Object.entries(value)) : {};

/** The formula's spill beside `columns` written down from A1, each a column of its own. */
export function spillBeside(formula: string, columns: readonly (readonly StoredCellValue[])[]): CellValue[][] {
  const height = Math.max(1, ...columns.map((column) => column.length));
  return spilledBeside(
    formula,
    Array.from({ length: height }, (_, r) => columns.map((column) => column[r] ?? "")),
  );
}

/** Each expected column matched by `answer`'s within `tolerance` of the largest magnitude in that column. */
export function expectColumnsWithin(answer: readonly (readonly CellValue[])[], expected: readonly (readonly number[])[], tolerance: number): void {
  expected.forEach((column, c) => {
    const largest = Math.max(Number.MIN_VALUE, ...column.map(Math.abs));
    column.forEach((value, r) => {
      const actual = answer[r]?.[c];
      assert.ok(typeof actual === "number" && Math.abs(actual - value) <= tolerance * largest, `row ${r}, column ${c}: ${String(actual)} vs ${value}`);
    });
  });
}
