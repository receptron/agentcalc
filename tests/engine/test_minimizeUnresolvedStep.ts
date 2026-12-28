// MINIMIZE's SLSQP on linear rows does not take Kraft's step-length test as convergence where B chose that step from a
// curvature learned across a step whose y was only the differenced gradients' rounding: such a B once shrank a step
// below the test's accuracy short of the minimum (the generated program of seed 934845). B starts afresh instead.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { LOCATION_TOLERANCE, NO_ROWS, scale } from "./minimizeConstraintsShared.ts";
import { isUnresolvedStep } from "../../src/engine/functions/slsqp-unresolved-step-math.ts";
import { differencedGradient } from "../../src/engine/functions/forward-difference-math.ts";
import { solveQuadraticProgram } from "../../src/engine/functions/quadratic-program-math.ts";
import { constrainedMinimum } from "../../src/engine/functions/slsqp-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";

const EVALUATIONS = 100000;
// MINIMIZE's own budget of f's evaluations.
const PUBLIC_EVALUATIONS = 2000;
const CURVED_SCALE = 1e9;
const CURVED_SLOPE = 1e4;
const CURVED_TARGET = 1e-7;
// On the row, the wall is WALL·z², whose minimum is z = 0.
const WALL = 1e24;
// On the row, STEEP_SLOPE·(z + STEEP_CURVE·z²), whose minimum is z = −1 / (2·STEEP_CURVE) = −STEEP_SLOPE.
const STEEP_SLOPE = 5e152;
const STEEP_RAMP = 1e160;
const STEEP_ONSET = 5e-8;
const STEEP_CURVE = 1e-153;
const STEEP_TOLERANCE = 1e-8;
const FREE = { lower: -Infinity, upper: Infinity };

// Trial 30 of test_minimizeConstraints.ts's scaled programs at MINIMIZE_SLSQP_SEED=934845: x = D·y, f scaled by s.
const Q = [
  [0.19350708676482664, -0.21569694280000096],
  [-0.21569694280000096, 0.7764744696316362],
];
const C = [-3.502746445592493, -0.09557344485074282];
const ROW = [0.9569668341428041, 0.9080143203027546];
const LEVEL = -0.06563186342353833;
const VARIABLES = [0.06193944452717249, 0.06541174378103566];
const FACTOR = 42325.27383314041;
// The row as the trial scaled it: its own factor, over D.
const SCALED_ROWS = { coefficients: [[0.04595623858218893, 0.04129066391934559]], rhs: [-0.00019522239214553688] };

const dot = (a: readonly number[], b: readonly number[]): number => a.reduce((total, value, at) => total + value * (b[at] ?? 0), 0);
const unscaled = (x: number[]): number[] => x.map((entry, at) => entry / (VARIABLES[at] ?? 1));
const objective = (x: number[]): number => {
  const y = unscaled(x);
  return (
    FACTOR *
    (0.5 *
      dot(
        y,
        Q.map((row) => dot(row, y)),
      ) +
      dot(C, y))
  );
};

describe("MINIMIZE's SLSQP across a step the differenced gradient cannot resolve", () => {
  it("answers QUADPROG's optimum of the scaled program", () => {
    const exact = solveQuadraticProgram({ q: Q, c: C, inequalities: { coefficients: [ROW], rhs: [LEVEL] }, equalities: NO_ROWS, bounds: [FREE, FREE] });
    assert.ok(!isSpreadsheetErrorValue(exact));
    const optimum = exact.x.map((entry, at) => entry * (VARIABLES[at] ?? 1));
    const found = constrainedMinimum({
      objective,
      start: [0, 0],
      box: [FREE, FREE],
      constraints: { linearInequalities: SCALED_ROWS, linearEqualities: NO_ROWS },
      evaluations: EVALUATIONS,
    });
    assert.ok(!isSpreadsheetErrorValue(found));
    const near = found.x.every((entry, at) => Math.abs(entry - (optimum[at] ?? 0)) <= LOCATION_TOLERANCE * scale(optimum[at] ?? 0));
    assert.ok(found.converged && near, JSON.stringify({ found, optimum }));
  });

  // Kraft's length test settles where B never learned from rounding, at its first budget, as before.
  it("still stops a strongly curved search on its equality at once", () => {
    const found = constrainedMinimum({
      objective: ([x = 0]) => CURVED_SCALE * x * x + CURVED_SLOPE * x + CURVED_SCALE,
      start: [0],
      box: [FREE],
      constraints: { linearInequalities: NO_ROWS, linearEqualities: { coefficients: [[1]], rhs: [CURVED_TARGET] } },
      evaluations: PUBLIC_EVALUATIONS,
    });
    assert.ok(!isSpreadsheetErrorValue(found) && found.converged, JSON.stringify(found));
    assert.equal(found.x[0], CURVED_TARGET);
  });

  // At the minimum, a rounding-taught B's length stop is kept where the identity's step finds no fall of the penalty.
  it("keeps a feasible minimum that the identity's step cannot leave", () => {
    const walled = ([x = 0, z = 0]: number[]): number =>
      CURVED_SCALE * x * x + CURVED_SLOPE * x + CURVED_SCALE + WALL * (Math.max(0, x - CURVED_TARGET + z) ** 2 + Math.max(0, x - CURVED_TARGET - z) ** 2);
    const found = constrainedMinimum({
      objective: walled,
      start: [0, 0],
      box: [FREE, FREE],
      constraints: { linearInequalities: NO_ROWS, linearEqualities: { coefficients: [[1, 0]], rhs: [CURVED_TARGET] } },
      evaluations: PUBLIC_EVALUATIONS,
    });
    assert.ok(!isSpreadsheetErrorValue(found) && found.converged, JSON.stringify(found));
    assert.deepEqual(found.x, [CURVED_TARGET, 0]);
  });

  // B fails its subproblem here and starts afresh; the marked stop must still meet the identity's check, not stand.
  it("checks a marked stop after B starts afresh from a failed subproblem", () => {
    const steep = ([x = 0, z = 0]: number[]): number =>
      CURVED_SCALE * x * x + CURVED_SLOPE * x + CURVED_SCALE + Math.min(STEEP_SLOPE, STEEP_RAMP * Math.max(0, x - STEEP_ONSET)) * (z + STEEP_CURVE * z * z);
    const found = constrainedMinimum({
      objective: steep,
      start: [0, 0],
      box: [FREE, FREE],
      constraints: { linearInequalities: NO_ROWS, linearEqualities: { coefficients: [[1, 0]], rhs: [CURVED_TARGET] } },
      evaluations: PUBLIC_EVALUATIONS,
    });
    assert.ok(!isSpreadsheetErrorValue(found) && found.converged, JSON.stringify(found));
    assert.ok(Math.abs((found.x[1] ?? 0) / STEEP_SLOPE + 1) < STEEP_TOLERANCE, JSON.stringify(found));
  });
});

// √ε, the difference step scipy's SLSQP takes; f near 1.6e5 rounds by about 2.4e-3 over it.
const STEP = Math.sqrt(Number.EPSILON);
const LARGE_F = 162140;
const SHORT = [-3e-13, -1.3e-13];
const ends = (value: number, steps = [STEP, STEP]) => [
  { value, steps },
  { value, steps },
];

describe("whether a step's y is the differenced gradients' rounding alone", () => {
  it("is where the step is shorter than the difference step and every slope change is within f's rounding", () => {
    assert.equal(isUnresolvedStep(SHORT, [0, -0.00390625], ends(LARGE_F)), true);
    assert.equal(isUnresolvedStep(SHORT, [0, 0], ends(LARGE_F)), true);
  });

  it("is not where a slope changes past f's rounding, however short the step", () => {
    assert.equal(isUnresolvedStep([-9e-9], [0.018], ends(0.014, [STEP])), false);
    assert.equal(isUnresolvedStep(SHORT, [0, 0.1], ends(LARGE_F)), false);
  });

  it("is not where the step reaches the difference step, whatever y is", () => {
    assert.equal(isUnresolvedStep([STEP, 0], [0, 0], ends(LARGE_F)), false);
    assert.equal(isUnresolvedStep([Number.NaN, 0], [0, 0], ends(LARGE_F)), false);
  });

  it("reads no slope along a coordinate the box fixes at either end", () => {
    assert.equal(
      isUnresolvedStep(
        SHORT,
        [1e9, 0],
        [
          { value: LARGE_F, steps: [0, STEP] },
          { value: LARGE_F, steps: [STEP, STEP] },
        ],
      ),
      true,
    );
  });

  it("leaves a slope change that is not a number to the update, and reads any change over an unbounded f as rounding", () => {
    assert.equal(isUnresolvedStep(SHORT, [Number.NaN, 0], ends(LARGE_F)), false);
    assert.equal(isUnresolvedStep(SHORT, [0, 0], ends(Number.POSITIVE_INFINITY)), true);
  });
});

describe("the width a differenced slope was taken over", () => {
  const BEHIND = 1e-12;
  const MOVE = 1.4e-13;
  // f is not finite ahead of z, so its slope is taken back to the box's bound, far nearer than √ε.
  const affine = ([x = 0, z = 0]: number[]): number => (z > BEHIND ? Infinity : 1 + (x + z));
  const box = [FREE, { lower: 0, upper: Infinity }];

  it("is the width that landed, so rounding over a step behind reads as rounding", () => {
    const from = differencedGradient(affine, [0, BEHIND], affine([0, BEHIND]), box);
    const to = differencedGradient(affine, [MOVE, BEHIND], affine([MOVE, BEHIND]), box);
    assert.ok(!isSpreadsheetErrorValue(from) && !isSpreadsheetErrorValue(to));
    assert.equal(from.widths[1], -BEHIND);
    const y = to.slopes.map((slope, k) => slope - (from.slopes[k] ?? 0));
    const ends = [
      { value: affine([0, BEHIND]), steps: from.widths },
      { value: affine([MOVE, BEHIND]), steps: to.widths },
    ];
    assert.equal(isUnresolvedStep([MOVE, 0], y, ends), true);
  });
});
