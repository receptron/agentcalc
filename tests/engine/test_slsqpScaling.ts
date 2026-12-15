// The SLSQP subproblem's power-of-two scaling: B's diagonal brought into [1, 4), every entry moved without rounding,
// and the step mapped back; for zero, non-finite and empty input it leaves the coordinate as it is.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { diagonalExponents, scaledSubproblem, unscaledStep } from "../../src/engine/functions/slsqp-scaling-math.ts";

const free = { lower: -Infinity, upper: Infinity };

describe("the SLSQP subproblem's scaling", () => {
  it("brings each diagonal entry of B into [1, 4)", () => {
    const exponents = diagonalExponents([
      [2e11, 3],
      [3, 0.01],
    ]);
    const scaled = scaledSubproblem(
      {
        hessian: [
          [2e11, 3],
          [3, 0.01],
        ],
        gradient: [1, 1],
        box: [free, free],
        inequalityGradients: [],
        equalityGradients: [],
      },
      exponents,
    );
    scaled.hessian.forEach((row, k) => assert.ok((row[k] ?? 0) >= 1 && (row[k] ?? 0) < 4, String(row[k])));
    assert.equal(scaled.hessian[0]?.[1], scaled.hessian[1]?.[0]);
  });

  it("leaves a coordinate alone where B's diagonal is 0, negative zero or not finite, and handles no coordinates", () => {
    assert.deepEqual(
      diagonalExponents([
        [0, 0],
        [0, -0],
      ]),
      [0, 0],
    );
    assert.deepEqual(
      diagonalExponents([
        [Infinity, 0],
        [0, Number.NaN],
      ]),
      [0, 0],
    );
    assert.deepEqual(diagonalExponents([]), []);
    assert.deepEqual(unscaledStep([], []), []);
  });

});

describe("the SLSQP subproblem's scaling, applied", () => {
  it("scales the gradient, the rows' columns and the box so the subproblem is the same one in d' = D⁻¹·d", () => {
    const input = {
      hessian: [
        [64, 0],
        [0, 1],
      ],
      gradient: [8, 1],
      box: [
        { lower: -1, upper: 2 },
        { lower: -Infinity, upper: 3 },
      ],
      inequalityGradients: [[4, 1]],
      equalityGradients: [[2, 5]],
    };
    const exponents = diagonalExponents(input.hessian);
    assert.deepEqual(exponents, [3, 0]);
    const scaled = scaledSubproblem(input, exponents);
    assert.deepEqual(scaled.hessian, [
      [1, 0],
      [0, 1],
    ]);
    assert.deepEqual(scaled.gradient, [1, 1]);
    assert.deepEqual(scaled.box, [
      { lower: -8, upper: 16 },
      { lower: -Infinity, upper: 3 },
    ]);
    assert.deepEqual(scaled.inequalityGradients, [[0.5, 1]]);
    assert.deepEqual(scaled.equalityGradients, [[0.25, 5]]);
    assert.deepEqual(unscaledStep([-8, 2], exponents), [-1, 2]);
  });

  it("rounds nothing: scaling and unscaling a step returns it bit for bit", () => {
    const exponents = [40, -37, 0];
    const d = [0.1, 1 / 3, -7e-300];
    const there = d.map((entry, k) => entry * 2 ** (exponents[k] ?? 0));
    assert.deepEqual(unscaledStep(there, exponents), d);
  });
});
