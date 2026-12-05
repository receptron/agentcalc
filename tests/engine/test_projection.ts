// Taking a vector's parts along an orthogonal basis out of it, in two passes, so what is left of
// a column far from 0 is its deviations from the exact mean.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { projectedOut } from "../../src/engine/functions/projection.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const SEED = 589;
const CASES = 400;
const DEVIATION_TOLERANCE = 1e-12;
const ones = (length: number): number[] => Array.from({ length }, () => 1);

/** Each whole number less the exact mean of all of them, from exact integer arithmetic. */
function exactDeviations(values: readonly number[]): number[] {
  const count = BigInt(values.length);
  const total = values.reduce((sum, value) => sum + BigInt(value), 0n);
  return values.map((value) => Number(BigInt(value) * count - total) / values.length);
}

const largest = (values: readonly number[]): number => Math.max(...values.map(Math.abs));

describe("a column far from 0 projected off the constant", () => {
  it("leaves the deviations from the exact mean once the column's sum passes 2^52", () => {
    const column = [999999999999990, 999999999999990, 1000000000000007, 1000000000000006, 1000000000000003];
    const { residual } = projectedOut([ones(5)], [5], column);
    assert.deepEqual(residual, exactDeviations(column));
  });

  it("leaves deviations within a whisker of the exact ones, for whole numbers up to 2^53 (seed printed)", () => {
    const random = seededRandom(SEED);
    Array.from({ length: CASES }).forEach((_, index) => {
      const offset = pick(random, [1e9, 1e12, 1e14, 1e15, 4e15, 8e15]);
      const rows = 2 + Math.floor(random() * 12);
      const column = Array.from({ length: rows }, () => offset + Math.floor(random() * 200) - 100);
      const exact = exactDeviations(column);
      const { residual } = projectedOut([ones(rows)], [rows], column);
      const allowed = DEVIATION_TOLERANCE * Math.max(largest(exact), 1);
      residual.forEach((value, place) => assert.ok(Math.abs(value - (exact[place] ?? 0)) <= allowed, `seed ${SEED} case ${index}: ${JSON.stringify(column)}`));
    });
  });

  it("takes the mean as the share along the constant", () => {
    const { shares } = projectedOut([ones(4)], [4], [1, 2, 3, 6]);
    assert.deepEqual(shares, [3]);
  });
});

describe("the edges of a projection", () => {
  it("leaves a vector as it is, as a copy, with no basis", () => {
    const vector = [1, 2, 3];
    const { shares, residual } = projectedOut([], [], vector);
    assert.deepEqual(shares, []);
    assert.deepEqual(residual, vector);
    assert.notEqual(residual, vector);
  });

  it("leaves nothing of a vector along the basis, and nothing of the zero vector", () => {
    assert.deepEqual(projectedOut([[1, 2, 2]], [9], [3, 6, 6]), { shares: [3], residual: [0, 0, 0] });
    assert.deepEqual(projectedOut([[1, 2, 2]], [9], [0, 0, 0]), { shares: [0], residual: [0, 0, 0] });
  });

  it("carries a NaN in the vector through to its share and residual", () => {
    const { shares, residual } = projectedOut([ones(3)], [3], [1, Number.NaN, 3]);
    assert.ok(Number.isNaN(shares[0]));
    assert.ok(residual.every(Number.isNaN));
  });

  it("leaves an empty vector empty", () => {
    assert.deepEqual(projectedOut([[]], [0], []), { shares: [Number.NaN], residual: [] });
  });
});
