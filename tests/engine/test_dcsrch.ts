// MINPACK-2's dcsrch as L-BFGS-B calls it, on one-dimensional functions whose trial steps follow by hand from
// dcstep's rules: extrapolation 1, 5, 21, 85 on a line, a quadratic's step clamped to the range, interpolation back
// from an overshoot, and a bisection where a value is not finite.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { dcsrchNext, dcsrchStart, type DcsrchLimits } from "../../src/engine/functions/dcsrch-math.ts";

const LIMITS: DcsrchLimits = { ftol: 1e-3, gtol: 0.9, xtol: 0.1, stpmin: 0, stpmax: 1e10 };
const MAX_TRIALS = 20;
const STEP_TOLERANCE = 1e-9;

interface Run {
  trials: number[];
  done: boolean;
}

/** dcsrch's trials on f from step 1 until it stops or `count` trials are made. */
function run(f: (t: number) => { value: number; slope: number }, count: number = MAX_TRIALS): Run {
  const trials: number[] = [];
  const go = (state: ReturnType<typeof dcsrchStart>, left: number): boolean => {
    if (left === 0) return false;
    trials.push(state.step);
    const outcome = dcsrchNext(state, f(state.step), LIMITS);
    return outcome.done || go(outcome.state, left - 1);
  };
  const done = go(dcsrchStart(f(0), 1, LIMITS), count);
  return { trials, done };
}

const near = (actual: readonly number[], expected: readonly number[]): boolean =>
  actual.length === expected.length && actual.every((value, i) => Math.abs(value - (expected[i] ?? 0)) <= STEP_TOLERANCE * Math.max(1, Math.abs(value)));

describe("dcsrch's trial steps", () => {
  it("extrapolates 1, 5, 21, 85 along a line, its slope never shrinking", () => {
    const { trials } = run((t) => ({ value: -t, slope: -1 }), 4);
    assert.deepEqual(trials, [1, 5, 21, 85]);
  });

  it("extrapolates a quadratic's step to the range's end, 5, where the strong Wolfe conditions hold (|−30| ≤ 0.9 · 40)", () => {
    const result = run((t) => ({ value: (t - 20) ** 2, slope: 2 * (t - 20) }));
    assert.ok(result.done && near(result.trials, [1, 5]), JSON.stringify(result));
  });

  it("interpolates back from a step that overshoots and stops at the minimum", () => {
    const result = run((t) => ({ value: 100 * (t - 0.3) ** 2, slope: 200 * (t - 0.3) }));
    assert.ok(result.done && near(result.trials, [1, 0.3]), JSON.stringify(result));
  });

  it("bisects toward the start where a value is not finite", () => {
    const { trials } = run((t) => (t >= 1 ? { value: Infinity, slope: 0 } : { value: (t - 0.3) ** 2, slope: 2 * (t - 0.3) }), 2);
    assert.deepEqual(trials, [1, 0.5]);
  });

  it("stops at once where the first step meets the strong Wolfe conditions", () => {
    const result = run((t) => ({ value: (t - 1) ** 2, slope: 2 * (t - 1) }));
    assert.ok(result.done && near(result.trials, [1]), JSON.stringify(result));
  });
});
