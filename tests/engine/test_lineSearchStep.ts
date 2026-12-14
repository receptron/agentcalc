// dcstep's unbracketed extrapolation: its far limit while the slope grows, the cubic or secant step otherwise, and
// dcsrch's 1.1 to 4 times range.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { extrapolatedStep, extrapolationRange } from "../../src/engine/functions/line-search-step-math.ts";

// (t − 10)² at t = 0 and t = 1: the cubic and the secant both land on its minimum, 10.
const QUADRATIC_START = { step: 0, value: 100, slope: -20 };
const QUADRATIC_ONE = { step: 1, value: 81, slope: -18 };
const QUADRATIC_MINIMUM = 10;
const STEP_TOLERANCE = 1e-12;

describe("dcstep's unbracketed extrapolation", () => {
  it("goes to the far limit while the slope's size grows, as dcstep's fourth case", () => {
    assert.equal(extrapolatedStep({ step: 0, value: 0, slope: -1 }, { step: 1, value: -2, slope: -2 }, { lower: 2.1, upper: 5 }), 5);
  });

  it("lands on a quadratic's minimum where the range allows it, and stops at the range's end otherwise", () => {
    const landed = extrapolatedStep(QUADRATIC_START, QUADRATIC_ONE, { lower: 0, upper: 100 });
    assert.ok(Math.abs(landed - QUADRATIC_MINIMUM) < STEP_TOLERANCE, `${landed}`);
    assert.equal(extrapolatedStep(QUADRATIC_START, QUADRATIC_ONE, { lower: 0, upper: 5 }), 5);
    assert.equal(extrapolatedStep(QUADRATIC_START, QUADRATIC_ONE, { lower: 12, upper: 20 }), 12);
  });

  it("gives dcsrch's range, 1.1 to 4 times the last step further, and so its run 1, 5, 21, 85", () => {
    assert.ok(Math.abs(extrapolationRange(1, 5).lower - 9.4) < 1e-12);
    assert.deepEqual([extrapolationRange(0, 1).upper, extrapolationRange(1, 5).upper, extrapolationRange(5, 21).upper], [5, 21, 85]);
  });
});
