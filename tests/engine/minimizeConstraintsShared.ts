// Tolerances and helpers the MINIMIZE-with-constraints tests share.

import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import type { LinearRows } from "../../src/engine/functions/linear-program-math.ts";

// Where x must land beside scipy's tight run, relative to max(1, |x|): scipy's own x is only this close (its ftol is
// on f, and f is flat at a minimum).
export const LOCATION_TOLERANCE = 1e-4;
// A derivative by differences agrees with the exact one to this share of max(1, |value|).
export const DIFFERENCE_TOLERANCE = 1e-8;
export const field = (value: object, key: string): unknown => Reflect.get(value, key);
export const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((entry) => typeof entry === "number");
export const scale = (value: number): number => Math.max(1, Math.abs(value));
export const spilled = (formula: string): unknown[] => spilledBeside(formula, [[""]]).flat();
export const NO_ROWS: LinearRows = { coefficients: [], rhs: [] };

/** The formula's x and f(x) within `tolerance` (relative past 1) of the expected ones. */
export function assertLandsOn(formula: string, expectedX: number[], expectedValue: number, tolerance = LOCATION_TOLERANCE): void {
  const answer = spilled(formula);
  assert.ok(isNumbers(answer), `${formula}: ${String(answer)}`);
  expectedX.forEach((expected, at) =>
    assert.ok(Math.abs((answer[at] ?? Number.NaN) - expected) <= tolerance * scale(expected), `${formula}: ${String(answer)}`),
  );
  assert.ok(Math.abs((answer[expectedX.length] ?? Number.NaN) - expectedValue) <= tolerance * scale(expectedValue), `${formula}: ${String(answer)}`);
}
