// The parts a sandwich covariance's middle is built from: exact group and window sums in the basis, the Gram matrix with
// its exponent carried apart where it would overflow, and the rounding test a Wald block must pass.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { basisRows, groupRows, isSingularToRounding, weightedGram, windowRows } from "../../src/engine/functions/score-rows-math.ts";
import { wideSumOfProducts } from "../../src/engine/functions/wide-sum-math.ts";
import { roundedSum } from "../../src/engine/functions/exact-sum-math.ts";

const SEED = 525;
const CASES = 300;
const MODULUS = 2 ** 31;
const MULTIPLIER = 1103515245;
const INCREMENT = 12345;

/** A linear congruential stream in [0, 1), so a failure reproduces from SEED. */
function streamFrom(seed: number): () => number {
  const state = { value: seed };
  return () => {
    state.value = (state.value * MULTIPLIER + INCREMENT) % MODULUS;
    return state.value / MODULUS;
  };
}

const identityFit = (columns: number[][]) => ({
  basis: columns,
  squaredLengths: columns.map(() => 1),
  r: columns.map((_, j) => columns.map((_cell, l) => (j === l ? 1 : 0))),
});

const valueOf = (partials: readonly number[]): number => roundedSum([...partials]);

describe("score rows summed exactly in the basis (#525)", () => {
  it("sums each window of up to L + 1 rows as the rows themselves summed, for random rows and every L", () => {
    const next = streamFrom(SEED);
    Array.from({ length: CASES }).forEach(() => {
      const count = 1 + Math.floor(next() * 12);
      const span = 1 + Math.floor(next() * 5);
      const column = Array.from({ length: count }, () => Math.round((next() - 0.5) * 1000) / 8);
      const rows = basisRows(
        identityFit([column]),
        column.map(() => 1),
      );
      const windows = windowRows(rows, span, 1);
      assert.equal(windows.length, count + span - 1);
      windows.forEach((window, end) => {
        const expected = column.slice(Math.max(0, end - span + 1), end + 1).reduce((sum, value) => sum + value, 0);
        assert.equal(valueOf(window[0] ?? []), expected, `window ending ${end} of ${span}`);
      });
    });
  });

  it("gives a group whose terms cancel exactly an exact 0, however large they are", () => {
    const column = [1e300, 3, -1e300, -3, 2 ** -1000, -(2 ** -1000)];
    const sums = groupRows(
      basisRows(
        identityFit([column]),
        column.map(() => 1),
      ),
      [0, 0, 0, 0, 1, 1],
      2,
      1,
    );
    assert.deepEqual(
      sums.map((row) => valueOf(row[0] ?? [])),
      [0, 0],
    );
  });
});

describe("the Gram matrix of score rows and the Wald block's rounding test (#525)", () => {
  it("forms the Gram matrix in doubles where it cannot overflow, and past that with the exponent carried apart", () => {
    const rows = [
      [1, 2],
      [3, -4],
    ];
    assert.deepEqual(weightedGram(rows, [1, 1], 2, 1), [
      [10, -10],
      [-10, 20],
    ]);
    const huge = [[1e154], [-1e154]];
    assert.equal(weightedGram(huge, [1, 1], 1, 1 / 2)[0]?.[0], 1e308);
    assert.equal(
      wideSumOfProducts([
        [1e200, 1e200],
        [-1e200, 1e200],
        [2, 3],
      ]),
      6,
    );
    assert.equal(wideSumOfProducts([[0, Number.MAX_VALUE]]), 0);
    assert.equal(wideSumOfProducts([[Number.MAX_VALUE, 2]]), Number.POSITIVE_INFINITY);
  });

  it("calls a block singular where a pivot is within rounding of its variance, and not where it is not", () => {
    const u = [1 / 3, 7 / 11];
    const rankOne = u.map((a) => u.map((b) => 2 * a * b));
    assert.equal(isSingularToRounding(rankOne), true);
    assert.equal(isSingularToRounding([[0]]), true);
    assert.equal(isSingularToRounding([[-1]]), true);
    assert.equal(isSingularToRounding([]), false);
    assert.equal(
      isSingularToRounding([
        [2, 1],
        [1, 2],
      ]),
      false,
    );
    assert.equal(
      isSingularToRounding([
        [1, 1 - 2 ** -20],
        [1 - 2 ** -20, 1],
      ]),
      false,
    );
  });
});
