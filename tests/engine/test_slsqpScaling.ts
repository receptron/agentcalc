// The SLSQP subproblem's power-of-two scaling: B's diagonal brought into [1, 4), every entry moved without rounding,
// and the step mapped back; for zero, non-finite and empty input it leaves the coordinate as it is.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { factorDiagonal, factorTimes, identityFactor, ldlFactored, type LdlFactor } from "../../src/engine/functions/ldl-factor-math.ts";
import type { Matrix } from "../../src/engine/functions/matrix-math.ts";
import { diagonalExponents, scaledSubproblem, unscaledStep } from "../../src/engine/functions/slsqp-scaling-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";

const free = { lower: -Infinity, upper: Infinity };

function factorOf(matrix: Matrix): LdlFactor {
  const factor = ldlFactored(matrix);
  assert.ok(!isSpreadsheetErrorValue(factor));
  return factor;
}

const diagonalOnly = (diagonal: number[]): LdlFactor => ({ ...identityFactor(diagonal.length), diagonal });

describe("the SLSQP subproblem's scaling", () => {
  it("brings each diagonal entry of B into [1, 4), and keeps B symmetric", () => {
    const curvature = factorOf([
      [2e11, 3],
      [3, 0.01],
    ]);
    const exponents = diagonalExponents(curvature);
    const scaled = scaledSubproblem({ curvature, gradient: [1, 1], box: [free, free], inequalityGradients: [], equalityGradients: [] }, exponents);
    factorDiagonal(scaled.curvature).forEach((value) => assert.ok(value >= 1 && value < 4, String(value)));
    assert.equal(factorTimes(scaled.curvature, [0, 1])[0], factorTimes(scaled.curvature, [1, 0])[1]);
  });

  it("leaves a coordinate alone where B's diagonal is 0, negative zero or not finite, and handles no coordinates", () => {
    assert.deepEqual(diagonalExponents(diagonalOnly([0, -0])), [0, 0]);
    assert.deepEqual(diagonalExponents(diagonalOnly([Infinity, Number.NaN])), [0, 0]);
    assert.deepEqual(diagonalExponents(identityFactor(0)), []);
    assert.deepEqual(unscaledStep([], []), []);
  });
});

describe("the SLSQP subproblem's scaling, applied", () => {
  it("scales B, the gradient, the rows' columns and the box so the subproblem is the same one in d' = D⁻¹·d", () => {
    const input = {
      curvature: factorOf([
        [64, 8],
        [8, 2],
      ]),
      gradient: [8, 1],
      box: [
        { lower: -1, upper: 2 },
        { lower: -Infinity, upper: 3 },
      ],
      inequalityGradients: [[4, 1]],
      equalityGradients: [[2, 5]],
    };
    const exponents = diagonalExponents(input.curvature);
    assert.deepEqual(exponents, [3, 0]);
    const scaled = scaledSubproblem(input, exponents);
    assert.deepEqual(factorTimes(scaled.curvature, [1, 0]), [1, 1]);
    assert.deepEqual(factorTimes(scaled.curvature, [0, 1]), [1, 2]);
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
