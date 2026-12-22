import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { scaledUpProgram, unscaledPrices, upscaleExponent } from "../../src/engine/functions/linear-program-scaling-math.ts";
import { SIMPLEX_TOLERANCE, type LinearProgram } from "../../src/engine/functions/simplex-math.ts";

describe("upscaleExponent", () => {
  it("brings entries all below the simplex's tolerance to a largest near 1, by a power of two", () => {
    [[1e-10], [1e-12, -3e-11], [-Number.MIN_VALUE], [SIMPLEX_TOLERANCE / 2, 0]].forEach((values) => {
      const exponent = upscaleExponent(values);
      // In powers of two, since 2^exponent itself overflows for the smallest numbers.
      const scaledPower = Math.log2(Math.max(...values.map(Math.abs))) + exponent;
      assert.ok(Number.isInteger(exponent) && exponent > 0 && Math.abs(scaledPower) <= 1, `${values} ${exponent}`);
    });
  });

  it("is 0 for entries at or above the tolerance, all zeros, none, or anything not finite", () => {
    [[SIMPLEX_TOLERANCE], [1, 1e-12], [-2], [0, 0], [], [NaN], [Infinity, 1e-12]].forEach((values) => {
      assert.equal(upscaleExponent(values), 0, `${values}`);
    });
  });
});

describe("scaledUpProgram", () => {
  const program: LinearProgram = {
    objective: [-1e-12, 0],
    rows: [
      { coefficients: [1e-10, 0], op: "<=", rhs: 1e-8 },
      { coefficients: [1, 1e12], op: "=", rhs: 1 },
      { coefficients: [0, 0], op: ">=", rhs: -1 },
    ],
  };

  it("scales the all-tiny row with its right side, and the all-tiny objective, by powers of two", () => {
    const scaled = scaledUpProgram(program);
    const [rowExponent] = scaled.rowExponents;
    assert.ok(rowExponent !== undefined && rowExponent > 0);
    assert.deepEqual(scaled.program.rows[0], { coefficients: [1e-10 * 2 ** rowExponent, 0], op: "<=", rhs: 1e-8 * 2 ** rowExponent });
    assert.deepEqual(scaled.program.objective, [-1e-12 * 2 ** scaled.objectiveExponent, 0]);
  });

  it("leaves every other row as the same object and a program with nothing tiny as it was", () => {
    const scaled = scaledUpProgram(program);
    assert.deepEqual(scaled.rowExponents.slice(1), [0, 0]);
    assert.equal(scaled.program.rows[1], program.rows[1]);
    assert.equal(scaled.program.rows[2], program.rows[2]);
    const plain: LinearProgram = { objective: [1, -2], rows: [{ coefficients: [3, 1e-12], op: "<=", rhs: 1e-20 }] };
    assert.deepEqual(scaledUpProgram(plain), { program: plain, rowExponents: [0], objectiveExponent: 0 });
  });
});

describe("unscaledPrices", () => {
  it("turns a price on the scaled rows and objective back into the given program's units", () => {
    const scaled = { program: { objective: [], rows: [] }, rowExponents: [10, 0, -3], objectiveExponent: 4 };
    assert.deepEqual(unscaledPrices([1, 2, 3], scaled), [2 ** 6, 2 * 2 ** -4, 3 * 2 ** -7]);
  });

  it("leaves the prices as they are where nothing was scaled, and a row without an exponent at the objective's", () => {
    const plain = { program: { objective: [], rows: [] }, rowExponents: [0, 0], objectiveExponent: 0 };
    assert.deepEqual(unscaledPrices([-0.5, 7], plain), [-0.5, 7]);
    assert.deepEqual(unscaledPrices([1, 1], { ...plain, rowExponents: [0], objectiveExponent: 2 }), [0.25, 0.25]);
    assert.deepEqual(unscaledPrices([], plain), []);
  });
});
