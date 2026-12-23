// Matrices the matrix-function suites compare: written as an array literal, and checked entry by entry.

import assert from "node:assert/strict";
import type { Matrix } from "../../src/engine/functions/matrix-math.ts";

export const literal = (a: Matrix): string => "{" + a.map((row) => row.join(",")).join(";") + "}";

/** The largest magnitude, 1 for a zero matrix: the scale an answer's error is measured against. */
export const largest = (a: Matrix): number => a.flat().reduce((most, value) => Math.max(most, Math.abs(value)), 0) || 1;

/** `actual` has `expected`'s shape, and each entry lies within `scale * tolerance` of it. */
export function expectMatrixClose(actual: Matrix, expected: Matrix, label: string, tolerance: number, scale = largest(expected)): void {
  assert.deepEqual(
    actual.map((row) => row.length),
    expected.map((row) => row.length),
    label,
  );
  expected.forEach((row, i) =>
    row.forEach((x, j) => {
      const y = actual[i]?.[j];
      assert.ok(y !== undefined && Math.abs(x - y) <= scale * tolerance, `${label} [${i},${j}] expected ${x}, got ${y}`);
    }),
  );
}
