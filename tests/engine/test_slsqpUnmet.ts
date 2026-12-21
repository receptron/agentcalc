// When SLSQP's linearised rows count as unmeetable: δ near 1 at a point that misses a row with linear rows alone, any
// δ above 0 at any point with a constraint LAMBDA; never where the subproblem met them unrelaxed.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isLinearisationUnmet } from "../../src/engine/functions/slsqp-unmet-math.ts";

const STUCK_WITHIN = 1e-6;
const TINY_RELAXATION = 5e-7;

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
