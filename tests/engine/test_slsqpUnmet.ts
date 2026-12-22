// When SLSQP's linearised rows count as unmeetable: δ near 1 at a point that misses a row with linear rows alone, any
// δ above 0 at any point with a constraint LAMBDA; never where the subproblem met them unrelaxed.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isLinearisationUnmet, rowOutOfReach, stepMissesLinearisation } from "../../src/engine/functions/slsqp-unmet-math.ts";

const STUCK_WITHIN = 1e-6;
const TINY_RELAXATION = 5e-7;
const FREE = { lower: -Infinity, upper: Infinity };
const rows = (inequalityValues: number[], inequalityGradients: number[][], equalityValues: number[] = [], equalityGradients: number[][] = []) => ({
  inequalityValues,
  inequalityGradients,
  equalityValues,
  equalityGradients,
});

describe("isLinearisationUnmet", () => {
  it("counts only δ near 1 at a point that misses a row, with linear rows alone", () => {
    [0, TINY_RELAXATION, 0.5, 1 - 2 * STUCK_WITHIN].forEach((relaxation) =>
      assert.equal(isLinearisationUnmet(relaxation, false, false), false, String(relaxation)),
    );
    [1 - STUCK_WITHIN, 1].forEach((relaxation) => assert.equal(isLinearisationUnmet(relaxation, false, false), true, String(relaxation)));
    [0.5, 1].forEach((relaxation) => assert.equal(isLinearisationUnmet(relaxation, false, true), false, String(relaxation)));
  });

  it("counts any δ above 0 with a constraint LAMBDA, at a point that meets the rows or not", () => {
    [false, true].forEach((feasible) => {
      [Number.MIN_VALUE, TINY_RELAXATION, 0.5, 1].forEach((relaxation) =>
        assert.equal(isLinearisationUnmet(relaxation, true, feasible), true, `${relaxation} ${feasible}`),
      );
      assert.equal(isLinearisationUnmet(0, true, feasible), false);
    });
  });

  it("never counts a negative δ, which no relaxed subproblem gives", () => {
    [false, true].forEach((lambdaRows) => assert.equal(isLinearisationUnmet(-1, lambdaRows, false), false));
  });
});

describe("stepMissesLinearisation", () => {
  it("catches a miss whose terms' sizes would overflow when summed", () => {
    assert.equal(stepMissesLinearisation(rows([1.5e308], [[-1e308]]), [1], [FREE]), true);
    assert.equal(stepMissesLinearisation(rows([-1e308], [[-1.5e308]]), [-1], [FREE]), true);
    assert.equal(stepMissesLinearisation(rows([], [], [1.5e308], [[-1e308]]), [1], [FREE]), true);
    assert.equal(stepMissesLinearisation(rows([1e308], [[-1e308]]), [1], [FREE]), false);
  });

  it("passes a step that meets every linearised row, to rounding, near 0 too", () => {
    assert.equal(stepMissesLinearisation(rows([1], [[-1]]), [1], [FREE]), false);
    assert.equal(stepMissesLinearisation(rows([0.1], [[-1]]), [0.1 + 1e-17], [FREE]), false);
    assert.equal(stepMissesLinearisation(rows([0], [[0, 1]]), [0, 1e-35], [FREE, FREE]), false);
    assert.equal(stepMissesLinearisation(rows([], [], [3], [[2]]), [-1.5], [FREE]), false);
    assert.equal(stepMissesLinearisation(rows([], [], []), [], []), false);
  });

  it("catches a step that misses a row beyond rounding, the box's clip included", () => {
    assert.equal(stepMissesLinearisation(rows([1.0000000001], [[-1]]), [1.00000000005], [{ lower: 0, upper: 1 }]), true);
    assert.equal(stepMissesLinearisation(rows([1], [[-1]]), [0.9], [FREE]), true);
    assert.equal(stepMissesLinearisation(rows([], [], [3], [[2]]), [-1.4], [FREE]), true);
    assert.equal(stepMissesLinearisation(rows([], [], [3], [[2]]), [-1.6], [FREE]), true);
  });

  it("holds the step in the box before judging it", () => {
    assert.equal(stepMissesLinearisation(rows([1.0000000001], [[-1]]), [1.0000000001], [FREE]), false);
    assert.equal(stepMissesLinearisation(rows([1.0000000001], [[-1]]), [1.0000000001], [{ lower: 0, upper: 1 }]), true);
  });

  it("reads a missing gradient entry or step entry as 0", () => {
    assert.equal(stepMissesLinearisation(rows([1], [[]]), [5], [FREE]), true);
    assert.equal(stepMissesLinearisation(rows([-1], [[1, 1]]), [0.5], [FREE]), false);
  });
});

describe("rowOutOfReach", () => {
  const unit = [{ lower: 0, upper: 1 }];
  it("compares terms whose products would underflow on a shared power-of-two scale", () => {
    const box = [
      { lower: -1, upper: 2.6e-164 },
      { lower: -1, upper: 2.6e-164 },
    ];
    assert.equal(rowOutOfReach(rows([1e-323], [[-1e-160, -1e-160]]), box), true);
    assert.equal(rowOutOfReach(rows([1e-323], [[-1e-160, -1e-160]]), [{ lower: -1, upper: 2.6e-163 }, box[1] ?? FREE]), false);
    assert.equal(rowOutOfReach(rows([], [], [1e-323], [[-1e-160, -1e-160]]), box), true);
  });

  it("keeps a miss and a reach beside a far bound, the products formed on mantissas", () => {
    const far = (top: number): { lower: number; upper: number }[] => [
      { lower: 0, upper: 1 },
      { lower: 0, upper: top },
    ];
    assert.equal(rowOutOfReach(rows([1.0000000001 * 2 ** -10], [[-(2 ** -10), 2 ** 60]]), far(2 ** 1004)), true);
    assert.equal(rowOutOfReach(rows([1.0000000001 * 2 ** -10], [[-(2 ** -10), 2 ** 60]]), far(2)), true);
    const reach = [0.4, 0.4, 0.4].map((upper) => ({ lower: 0, upper }));
    const gradient = [-(2 ** -80), -(2 ** -80), -(2 ** -80), 1];
    assert.equal(rowOutOfReach(rows([2 ** -80], [gradient]), [...reach, { lower: 0, upper: 2 ** 994 }]), false);
    assert.equal(rowOutOfReach(rows([2 ** -80], [gradient]), [...reach, { lower: 0, upper: 1 }]), false);
  });

  it("catches a row the box keeps from 0 by more than its sum's rounding, however small", () => {
    assert.equal(rowOutOfReach(rows([1.0000000001 / 1024], [[-1 / 1024]]), unit), true);
    assert.equal(rowOutOfReach(rows([1.0000000000004], [[-1]]), unit), true);
    assert.equal(rowOutOfReach(rows([], [], [-1], [[0.5]]), unit), true);
    assert.equal(rowOutOfReach(rows([], [], [2], [[-1]]), unit), true);
  });

  it("passes a row the box lets reach 0, to rounding, or that an open side lets reach anything", () => {
    assert.equal(rowOutOfReach(rows([1], [[-1]]), unit), false);
    assert.equal(rowOutOfReach(rows([1 + Number.EPSILON], [[-1]]), unit), false);
    assert.equal(rowOutOfReach(rows([5], [[-1]]), [FREE]), false);
    assert.equal(rowOutOfReach(rows([], [], [0.5], [[-1]]), unit), false);
    assert.equal(rowOutOfReach(rows([-1], [[0]]), [FREE]), false);
    assert.equal(rowOutOfReach(rows([], [], []), []), false);
  });

  it("reads a zero entry as no slope, whatever its bound", () => {
    assert.equal(rowOutOfReach(rows([1], [[0, -1]]), [FREE, unit[0] ?? FREE]), false);
    assert.equal(rowOutOfReach(rows([2], [[0, -1]]), [FREE, unit[0] ?? FREE]), true);
  });
});
