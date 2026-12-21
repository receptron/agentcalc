// When SLSQP's linearised rows count as unmeetable: δ near 1 with linear rows alone, any δ past rounding with a
// constraint LAMBDA; never where the subproblem met them unrelaxed.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isLinearisationUnmet } from "../../src/engine/functions/slsqp-unmet-math.ts";

const ROUNDING = 1e-6;

describe("isLinearisationUnmet", () => {
  it("counts only δ near 1 with linear rows alone", () => {
    [0, ROUNDING, 0.5, 1 - 2 * ROUNDING].forEach((relaxation) => assert.equal(isLinearisationUnmet(relaxation, false), false, String(relaxation)));
    [1 - ROUNDING, 1].forEach((relaxation) => assert.equal(isLinearisationUnmet(relaxation, false), true, String(relaxation)));
  });

  it("counts any δ past rounding with a constraint LAMBDA", () => {
    [2 * ROUNDING, 0.5, 1 - ROUNDING, 1].forEach((relaxation) => assert.equal(isLinearisationUnmet(relaxation, true), true, String(relaxation)));
    [0, ROUNDING / 2, ROUNDING].forEach((relaxation) => assert.equal(isLinearisationUnmet(relaxation, true), false, String(relaxation)));
  });

  it("never counts a negative δ, which no relaxed subproblem gives", () => {
    [false, true].forEach((lambdaRows) => assert.equal(isLinearisationUnmet(-1, lambdaRows), false));
  });
});
