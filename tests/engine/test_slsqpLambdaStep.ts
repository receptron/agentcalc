// The subproblem step with a constraint LAMBDA, in scipy's order: its failure statuses first, then the plain step where
// the rows are consistent, else scipy's augmented step with its weight and the solve's own multipliers.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { identityFactor } from "../../src/engine/functions/ldl-factor-math.ts";
import { isRefused, lambdaSubproblemStep } from "../../src/engine/functions/slsqp-lambda-step-math.ts";
import type { Step, SubproblemInput } from "../../src/engine/functions/slsqp-subproblem-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";

// scipy's augmented solve starts δ's least-squares weight at 100, so δ's curvature, which a wholly relaxed row's
// multiplier carries, is its square.
const SCIPY_DELTA_CURVATURE = 1e4;
const AGREEMENT = 1e-9;
const FREE = { lower: -Infinity, upper: Infinity };

const input = (overrides: Partial<SubproblemInput>): SubproblemInput => ({
  curvature: identityFactor(1),
  gradient: [-4],
  box: [{ lower: 0, upper: 2 }],
  inequalityValues: [],
  inequalityGradients: [],
  equalityValues: [],
  equalityGradients: [],
  ...overrides,
});

function stepOf(subproblem: SubproblemInput): Step {
  const step = lambdaSubproblemStep(subproblem);
  assert.ok(!isRefused(step) && !isSpreadsheetErrorValue(step), JSON.stringify(step));
  return step;
}

describe("lambdaSubproblemStep", () => {
  it("takes scipy's augmented step past a flat row: δ at 1, f's step, the row's multiplier δ's curvature", () => {
    // MINIMIZE((p-2)^2) from 0 in [0, 2] with 1 - p³ ≤ 0: the row's differenced slope at 0 is exactly 0.
    const step = stepOf(input({ inequalityValues: [1], inequalityGradients: [[0]] }));
    assert.equal(step.inconsistent, true);
    assert.ok(Math.abs(step.relaxation - 1) <= AGREEMENT, String(step.relaxation));
    assert.ok(Math.abs((step.d[0] ?? 0) - 2) <= AGREEMENT, String(step.d));
    assert.ok(Math.abs((step.inequalityMultipliers[0] ?? 0) / SCIPY_DELTA_CURVATURE - 1) <= AGREEMENT, String(step.inequalityMultipliers));
  });

  it("keeps the plain step where its rows are consistent", () => {
    const step = stepOf(input({ inequalityValues: [1], inequalityGradients: [[-1]] }));
    assert.equal(step.inconsistent, undefined);
    assert.equal(step.relaxation, 0);
    assert.ok(Math.abs((step.d[0] ?? 0) - 2) <= AGREEMENT, String(step.d));
  });

  it("takes the augmented step where meeting a row leaves the box by a hair, which the plain solve would accept", () => {
    const step = stepOf(input({ box: [{ lower: 0, upper: 1 }], inequalityValues: [1.0000000001], inequalityGradients: [[-1]] }));
    assert.equal(step.inconsistent, true);
    assert.ok(step.relaxation > 0, String(step.relaxation));
  });

  it("takes the augmented step for singular equalities as many as the free coordinates, as scipy's lsq does (mode 6)", () => {
    const twins = {
      curvature: identityFactor(2),
      gradient: [0, 0],
      box: [FREE, FREE],
      equalityValues: [0, -1],
      equalityGradients: [
        [1, 1],
        [1, 1],
      ],
    };
    const step = stepOf(input(twins));
    assert.equal(step.inconsistent, true);
  });

  it("is refused where the equalities outnumber the free coordinates, scipy's status 2", () => {
    const step = lambdaSubproblemStep(input({ equalityValues: [1, 2], equalityGradients: [[1], [1]] }));
    assert.ok(isRefused(step), JSON.stringify(step));
  });
});

const equalityPastTheBox = (slope: number): SubproblemInput =>
  input({
    curvature: identityFactor(2),
    gradient: [slope, 0],
    box: [
      { lower: 0, upper: 2 },
      { lower: -1, upper: 1 },
    ],
    equalityValues: [100],
    equalityGradients: [[-1, 0]],
  });

describe("lambdaSubproblemStep: square equalities and the whole relaxation", () => {
  it("solves equalities as many as the free coordinates alone, past the box, then clips the step, as scipy's lsei and lsq do", () => {
    // MINIMIZE(3000·p) from 0.1 in [0, 2] with 1 − p² = 0: the equality asks for a step of 4.95.
    const step = stepOf(input({ gradient: [3000], box: [{ lower: -0.1, upper: 1.9 }], equalityValues: [0.99], equalityGradients: [[-0.2]] }));
    assert.equal(step.inconsistent, undefined);
    assert.deepEqual(step.d, [1.9]);
    assert.ok(Math.abs((step.equalityMultipliers[0] ?? 0) / ((4.95 + 3000) / 0.2) - 1) <= AGREEMENT, String(step.equalityMultipliers));
  });

  it("relaxes the rows wholly where that is the augmented minimum, with the face's own multipliers", () => {
    const step = stepOf(equalityPastTheBox(5e7));
    assert.equal(step.relaxation, 1);
    assert.deepEqual(step.d, [0, 0]);
    assert.equal(step.equalityMultipliers[0], 5e7);
  });

  it("keeps the augmented solve where δ stops short of 1, as scipy's lsq does", () => {
    // x86_64 scipy 1.18.1, the same subproblem through lsq: s = (2, 0), h4 = 1 − δ = 0.02, the multiplier 98.
    const step = stepOf(equalityPastTheBox(1));
    assert.ok(Math.abs(step.relaxation - 0.98) <= AGREEMENT, String(step.relaxation));
    assert.ok(Math.abs((step.d[0] ?? 0) - 2) <= AGREEMENT, String(step.d));
    assert.ok(Math.abs((step.equalityMultipliers[0] ?? 0) / 98 - 1) <= AGREEMENT, String(step.equalityMultipliers));
  });
});

describe("lambdaSubproblemStep: as many rows as a table holds", () => {
  it("answers past more flat rows than a call's arguments can carry", () => {
    const ROWS = 150_000;
    const step = lambdaSubproblemStep(
      input({ inequalityValues: Array.from({ length: ROWS }, () => 1), inequalityGradients: Array.from({ length: ROWS }, () => [0]) }),
    );
    assert.ok(!isSpreadsheetErrorValue(step), JSON.stringify(step));
  });
});
