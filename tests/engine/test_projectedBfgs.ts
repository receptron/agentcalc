// The projected BFGS search: exact minima of small problems, its stopping rules, and generated box-constrained
// quadratics whose minimum is known in closed form.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { bfgsUpdated } from "../../src/engine/functions/bfgs-update-math.ts";
import { clampedIntoBox } from "../../src/engine/functions/box-step-math.ts";
import { projectedBfgs, type ValueAndGradient } from "../../src/engine/functions/projected-bfgs-math.ts";
import { GRADIENT_TOLERANCE, ruleHolds } from "./scipyStopRules.ts";
import { forTrials } from "./seededRandom.ts";

// scipy's gtol bounds the projected gradient where the search stops; a quadratic with curvature 2a is then within
// gtol / 2a of its minimum, and this allows for that with room.
const POINT_TOLERANCE = 1e-4;
const WIDE = { lower: [-10, -10], upper: [10, 10] };

/** Σ a_i (x_i − c_i)² and its gradient. */
const diagonalQuadratic =
  (weights: readonly number[], centre: readonly number[]) =>
  (x: number[]): ValueAndGradient => ({
    value: x.reduce((sum, value, i) => sum + (weights[i] ?? 0) * (value - (centre[i] ?? 0)) ** 2, 0),
    gradient: x.map((value, i) => 2 * (weights[i] ?? 0) * (value - (centre[i] ?? 0))),
  });

const nearMatrix = (actual: readonly (readonly number[])[], expected: readonly (readonly number[])[], label: string): void =>
  expected.forEach((row, i) => near(actual[i] ?? [], row, `${label} row ${i}`));

const near = (actual: readonly number[], expected: readonly number[], label: string): void =>
  expected.forEach((value, i) => assert.ok(Math.abs((actual[i] ?? Number.NaN) - value) <= POINT_TOLERANCE, `${label} [${i}]: ${actual[i]} vs ${value}`));

describe("projected BFGS on small problems", () => {
  it("finds a quadratic's minimum inside the box, and one at a bound", () => {
    near(projectedBfgs(diagonalQuadratic([1, 3], [2, -1]), [0, 0], WIDE).x, [2, -1], "inside");
    near(projectedBfgs(diagonalQuadratic([1, 3], [20, -1]), [0, 0], WIDE).x, [10, -1], "at the upper bound");
  });

  it("finds a coupled quadratic's minimum", () => {
    const coupled = (x: number[]): ValueAndGradient => {
      const [a = 0, b = 0] = x;
      return { value: a * a + a * b + b * b - 3 * a, gradient: [2 * a + b - 3, a + 2 * b] };
    };
    near(projectedBfgs(coupled, [5, 5], WIDE).x, [2, -1], "coupled");
  });

  it("finds Rosenbrock's minimum", () => {
    const rosenbrock = (x: number[]): ValueAndGradient => {
      const [a = 0, b = 0] = x;
      return { value: (1 - a) ** 2 + 100 * (b - a * a) ** 2, gradient: [-2 * (1 - a) - 400 * a * (b - a * a), 200 * (b - a * a)] };
    };
    near(projectedBfgs(rosenbrock, [-1.2, 1], WIDE).x, [1, 1], "rosenbrock");
  });

  it("stays at a start whose projected gradient is within gtol, and at one whose value is not finite", () => {
    assert.deepEqual(projectedBfgs(diagonalQuadratic([1], [1e-6]), [0], { lower: [-1], upper: [1] }).x, [0]);
    const failed = (): ValueAndGradient => ({ value: Infinity, gradient: [0, 0] });
    assert.deepEqual(projectedBfgs(failed, [3, 4], WIDE), {
      x: [3, 4],
      value: Infinity,
      settled: true,
      stop: "gtol",
      previousValue: null,
      iterations: 0,
      evaluations: 1,
      evaluationsAtLastStep: 1,
    });
  });
});

// x³ + 1E-6·x from 2⁵⁴ in [−1, 2⁵⁴]: the whole step's projected point is −1, but 2⁵⁴ + (−1 − 2⁵⁴) rounds to 0,
// where the gradient is only 1E-6; the minimum is the lower bound.
const CUBE = 3;
const SMALL_SLOPE = 1e-6;
const FAR_START = 2 ** 54;
// 2⁵⁰ + (x − 2⁵⁴ − 8)²/2 from 2⁵⁴: scipy 1.18.1's L-BFGS-B ends at 2⁵⁴ + 4 with the value 2⁵⁰ + 8.
const FAR_CENTRE_OFFSET = 8;
const FAR_FLOOR = 2 ** 50;
const SCIPY_FAR_STEP = 4;
// 3E9 + (x − 2⁵³ − 2 − 5.5)²/2 from 2⁵³ + 2, where the doubles are 2 apart: scipy 1.18.1 ends at the start + 4.
const WIDE_START = 2 ** 53 + 2;
const WIDE_CENTRE_OFFSET = 5.5;
const WIDE_FLOOR = 3e9;
const SCIPY_WIDE_STEP = 4;
const SCIPY_WIDE_VALUE = 3000000001.125;
// (x − 2⁵⁴ − 2.0625)² in [2⁵⁴, 2⁵⁴ + 8]: scipy 1.18.1 calls f at these offsets and ends abnormally at 2⁵⁴ + 4.
const REPEAT_CENTRE_OFFSET = 2.0625;
const REPEAT_ROOM = 8;
const SCIPY_REPEAT_CALLS = [0, 4, 0, 4, 0, 4];
// −x in [0, 1E13]: each line extrapolates to 1E10, and scipy 1.18.1 stops past maxfun after finishing the line.
const RAMP_UPPER = 1e13;
const SCIPY_RAMP_END = 8340000000001;
const SCIPY_RAMP_CALLS = 15014;
// −x, bending up past the kink, in [0, 1E13]: scipy 1.18.1 checks maxfun after its last accepted step, under it, and
// its last line search then fails past it.
const KINK = 8331000000000;
const SCIPY_KINKED_END = 8330000000001;
const SCIPY_KINKED_STEPS = 834;
const SCIPY_KINKED_CALLS = 15016;
const SCIPY_KINKED_CALLS_AT_LAST_STEP = 14996;
// The gradient at 0 is 2⁵²⁰, whose square, and its product with d = 2⁵²⁰, overflow.
const STEEP_WEIGHT = 2 ** 519;
// Steep enough that every step from 1 down to 2⁻¹⁹ projects onto the opposite bound, as far from 0 as the start.
const STEEP_CURVATURE = 2 ** 22;

describe("projected BFGS against a bound its whole step overshoots", () => {
  it("reaches the minimum where the whole step projects onto the opposite bound", () => {
    const f = (x: number[]): ValueAndGradient => ({ value: STEEP_CURVATURE * (x[0] ?? 0) ** 2, gradient: [2 * STEEP_CURVATURE * (x[0] ?? 0)] });
    const answer = projectedBfgs(f, [1], { lower: [-1], upper: [1] });
    assert.ok(answer.settled);
    assert.ok(Math.abs(answer.x[0] ?? 1) <= POINT_TOLERANCE, `${answer.x[0]}`);
  });

  it("reaches it in two dimensions, a second coordinate changing every projected trial", () => {
    const f = (x: number[]): ValueAndGradient => {
      const [a = 0, b = 0] = x;
      return { value: STEEP_CURVATURE * a * a + b * b, gradient: [2 * STEEP_CURVATURE * a, 2 * b] };
    };
    const answer = projectedBfgs(f, [1, 1], { lower: [-1, -1], upper: [1, 1] });
    assert.ok(answer.settled);
    near(answer.x, [0, 0], "minimum");
  });
});

describe("projected BFGS's steps and updates", () => {
  it("never accepts a step that projection turns uphill", () => {
    const f = (x: number[]): ValueAndGradient => {
      const [a = 0, b = 0] = x;
      return { value: -a - b + 0.75 * b * b - b * b * (b - 1) ** 2, gradient: [-1, -1 + 1.5 * b - 2 * b * (b - 1) ** 2 - 2 * b * b * (b - 1)] };
    };
    const firstIterate = f([1, 1]).value;
    const answer = projectedBfgs(f, [0, 0], { lower: [-10, -10], upper: [1.05246, 10] });
    assert.ok(answer.value < firstIterate, `${answer.value} vs ${firstIterate}`);
    assert.equal(answer.value, f(answer.x).value);
  });

  it("skips an update without curvature, matrix and flag alike, and scales the first one made by s·y / y·y", () => {
    const start = {
      inverse: [
        [1, 0],
        [0, 1],
      ],
      learned: false,
    };
    const skipped = bfgsUpdated(start, [1, 1], [0, -2], [-1, -1]);
    assert.deepEqual(skipped, start);
    const made = bfgsUpdated(skipped, [1, 3], [0, 6], [-1, -3]);
    assert.equal(made.learned, true);
    // By hand: from 0.5·I (s·y 18 over y·y 36) the BFGS formula gives [[11/18, 1/6], [1/6, 1/2]]; from I, unscaled, its corner is 7/6.
    nearMatrix(
      made.inverse,
      [
        [11 / 18, 1 / 6],
        [1 / 6, 1 / 2],
      ],
      "scaled",
    );
    nearMatrix(
      bfgsUpdated({ inverse: start.inverse, learned: true }, [1, 3], [0, 6], [-1, -3]).inverse,
      [
        [7 / 6, 1 / 6],
        [1 / 6, 1 / 2],
      ],
      "unscaled",
    );
  });

  it("leaves a coordinate without bounds free, its gradient in the stopping test", () => {
    const answer = projectedBfgs(diagonalQuadratic([1], [1]), [0], { lower: [], upper: [] });
    near(answer.x, [1], "unbounded");
    near(projectedBfgs(diagonalQuadratic([1], [-1]), [0], { lower: [], upper: [] }).x, [-1], "unbounded below");
  });

  it("takes the first step 1 / |d| where |d|² and g·d overflow, reaching a steep minimum", () => {
    const answer = projectedBfgs(diagonalQuadratic([STEEP_WEIGHT], [1]), [0], { lower: [], upper: [] });
    assert.deepEqual(answer, {
      x: [1],
      value: 0,
      settled: true,
      stop: "gtol",
      previousValue: 1.7161994150326524e156,
      iterations: 1,
      evaluations: 2,
      evaluationsAtLastStep: 2,
    });
  });
});

/** ½(x − 2⁵⁴ − 8)² + 2⁵⁰, whose first step from 2⁵⁴ rounds back to the start. */
const shallow = (x: number[]): ValueAndGradient => {
  const offset = (x[0] ?? 0) - (FAR_START + FAR_CENTRE_OFFSET);
  return { value: FAR_FLOOR + offset ** 2 / 2, gradient: [offset] };
};

const REPEAT_BOX = { lower: [FAR_START], upper: [FAR_START + REPEAT_ROOM] };

/** (x − 2⁵⁴ − 2.0625)², each x it is called at recorded as its offset from 2⁵⁴. */
const repeatedRecording =
  (calls: number[]) =>
  (x: number[]): ValueAndGradient => {
    calls.push((x[0] ?? 0) - FAR_START);
    const offset = (x[0] ?? 0) - FAR_START - REPEAT_CENTRE_OFFSET;
    return { value: offset ** 2, gradient: [2 * offset] };
  };

/** −x + t², t = max(0, x − KINK): a ramp that bends up past the kink. */
const kinked = (x: number[]): ValueAndGradient => {
  const past = Math.max(0, (x[0] ?? 0) - KINK);
  return { value: -(x[0] ?? 0) + past ** 2, gradient: [-1 + 2 * past] };
};

/** −x, a ramp falling for ever. */
const ramp = (x: number[]): ValueAndGradient => ({ value: -(x[0] ?? 0), gradient: [-1] });

describe("projected BFGS's whole step and its start", () => {
  it("reaches the projected point of a whole step exactly, though x + d rounds away from it", () => {
    const cubic = (x: number[]): ValueAndGradient => {
      const at = x[0] ?? 0;
      return { value: at ** CUBE + SMALL_SLOPE * at, gradient: [CUBE * at ** 2 + SMALL_SLOPE] };
    };
    const answer = projectedBfgs(cubic, [FAR_START], { lower: [-1], upper: [FAR_START] });
    assert.deepEqual(answer.x, [-1]);
  });

  it("hands dcsrch a first trial that rounds back to the start, and stops where scipy's L-BFGS-B stops", () => {
    // From 2⁵⁴, d = 8 and the first step 1/8 adds 1, which rounds away; dcsrch extrapolates to 5, which rounds to 4.
    const answer = projectedBfgs(shallow, [FAR_START], { lower: [-Infinity], upper: [Infinity] });
    assert.deepEqual(answer, {
      x: [FAR_START + SCIPY_FAR_STEP],
      value: FAR_FLOOR + (SCIPY_FAR_STEP - FAR_CENTRE_OFFSET) ** 2 / 2,
      settled: true,
      stop: "ftol",
      previousValue: 1125899906842656,
      iterations: 1,
      evaluations: 2,
      evaluationsAtLastStep: 2,
    });
  });

  it("updates with the step stp·d, not the rounded move between the points, as scipy's L-BFGS-B", () => {
    // From 2⁵³ + 2 the first step adds 1, which rounds to 2: learning from 2 gives the inverse Hessian 1, from 1 it is 0.5.
    const start = WIDE_START;
    const rounded = (x: number[]): ValueAndGradient => {
      const offset = (x[0] ?? 0) - start - WIDE_CENTRE_OFFSET;
      return { value: WIDE_FLOOR + offset ** 2 / 2, gradient: [offset] };
    };
    const answer = projectedBfgs(rounded, [start], { lower: [-Infinity], upper: [Infinity] });
    assert.deepEqual(answer, {
      x: [start + SCIPY_WIDE_STEP],
      value: SCIPY_WIDE_VALUE,
      settled: true,
      stop: "ftol",
      previousValue: 3000000006.125,
      iterations: 2,
      evaluations: 3,
      evaluationsAtLastStep: 3,
    });
  });

  it("reuses the last point evaluated when a trial rounds onto it, calling f where scipy's L-BFGS-B calls it", () => {
    // Interpolating back from start + 4 proposes start + 2.0625, which rounds to start + 4 again.
    const calls: number[] = [];
    const answer = projectedBfgs(repeatedRecording(calls), [FAR_START], REPEAT_BOX);
    assert.deepEqual(calls, SCIPY_REPEAT_CALLS);
    assert.deepEqual(answer, {
      x: [FAR_START + SCIPY_FAR_STEP],
      value: (SCIPY_FAR_STEP - REPEAT_CENTRE_OFFSET) ** 2,
      settled: false,
      stop: "line search",
      previousValue: 4.25390625,
      iterations: 1,
      evaluations: 6,
      evaluationsAtLastStep: 4,
    });
  });
});

describe("projected BFGS's budgets and its start", () => {
  it("finishes the line search under way when maxfun runs out, stopping where scipy's L-BFGS-B stops", () => {
    const calls = { count: 0 };
    const descent = (x: number[]): ValueAndGradient => {
      calls.count += 1;
      return ramp(x);
    };
    const answer = projectedBfgs(descent, [0], { lower: [0], upper: [RAMP_UPPER] });
    assert.deepEqual(answer, {
      x: [SCIPY_RAMP_END],
      value: -SCIPY_RAMP_END,
      settled: false,
      stop: "budget",
      previousValue: -8330000000001,
      iterations: 835,
      evaluations: SCIPY_RAMP_CALLS,
      evaluationsAtLastStep: SCIPY_RAMP_CALLS,
    });
    assert.equal(calls.count, SCIPY_RAMP_CALLS);
  });

  it("clamps the start into the box, and counts a slope pushing out of a bound it sits at as no slope", () => {
    const answer = projectedBfgs(diagonalQuadratic([1], [-5]), [3], { lower: [0], upper: [1] });
    assert.deepEqual(answer.x, [0]);
    assert.equal(answer.settled, true);
  });
});

const baseSeed = Number(process.env["PROJECTED_BFGS_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 200;
const MAX_SIZE = 5;
const WEIGHT_RANGE = 10;
const MIN_WEIGHT = 0.1;
const CENTRE_RANGE = 20;
const BOX_RANGE = 10;
const HALF = 0.5;
// f's rounding, in units of its largest value per term, where the value at the minimum and at the stop are compared.
const VALUE_ROUNDINGS = 4;
// Seeds a fixed gap above the minimum once failed: a gtol stop within gtol of the bound its slope pushes into (873),
// and ftol stops where a step nearly across the slope lowered f by little or nothing, short of the minimum scipy's
// L-BFGS-B reaches there.
const PINNED_SEEDS = [767378, 873, 2165, 4427, 4607, 4724];

interface BoxedQuadratic {
  weights: number[];
  centre: number[];
  box: { lower: number[]; upper: number[] };
  start: number[];
}

/** A random Σ a_i (x_i − c_i)² in a random box, and a start. */
function boxedQuadratic(random: () => number): BoxedQuadratic {
  const size = 1 + Math.floor(random() * MAX_SIZE);
  const draw = (range: number): number[] => Array.from({ length: size }, () => (random() - HALF) * range);
  const weights = Array.from({ length: size }, () => MIN_WEIGHT + random() * WEIGHT_RANGE);
  const centre = draw(CENTRE_RANGE);
  const corners = [draw(BOX_RANGE), draw(BOX_RANGE)];
  const box = {
    lower: corners[0]?.map((value, i) => Math.min(value, corners[1]?.[i] ?? value)) ?? [],
    upper: corners[0]?.map((value, i) => Math.max(value, corners[1]?.[i] ?? value)) ?? [],
  };
  return { weights, centre, box, start: draw(CENTRE_RANGE) };
}

/** What a gtol stop can leave above the minimum: a slope within gtol leaves at most g² / 4a; a larger one is within gtol
 *  of the bound it pushes into, and leaves at most gtol·|g| there. */
const gtolGap = (weights: readonly number[], gradient: readonly number[]): number =>
  gradient.reduce(
    (total, slope, i) => total + (Math.abs(slope) <= GRADIENT_TOLERANCE ? slope ** 2 / (4 * (weights[i] ?? 1)) : GRADIENT_TOLERANCE * Math.abs(slope)),
    0,
  );

/** The search's stop on `quadratic`: settled by scipy's rule in the box, its value f's own, between the minimum and the
 *  start's, and at a gtol stop within what that rule leaves. ftol bounds only the last step's decrease, not the gap. */
function assertStopsWell({ weights, centre, box, start }: BoxedQuadratic, context: string): void {
  const f = diagonalQuadratic(weights, centre);
  const answer = projectedBfgs(f, start, box);
  const [lowest, highest] = [f(clampedIntoBox(centre, box)).value, f(clampedIntoBox(start, box)).value];
  const rounding = VALUE_ROUNDINGS * weights.length * Number.EPSILON * Math.max(highest, 1);
  assert.ok(answer.settled && ruleHolds(answer, f, box), `${context}: ${answer.stop}`);
  assert.equal(answer.value, f(answer.x).value, context);
  assert.deepEqual(clampedIntoBox(answer.x, box), answer.x, context);
  assert.ok(answer.value >= lowest - rounding && answer.value <= highest + rounding, `${context}: ${answer.value} vs ${lowest}`);
  if (answer.stop === "gtol") assert.ok(answer.value - lowest <= gtolGap(weights, f(answer.x).gradient) + rounding, `${context}: ${answer.value} vs ${lowest}`);
}

/** assertStopsWell on TRIALS quadratics drawn from `seed`. */
const assertStopsWellFrom = (seed: number): void => forTrials(seed, TRIALS, (random) => assertStopsWell(boxedQuadratic(random), `seed ${seed}`));

describe(`generated box-constrained quadratics (seed ${baseSeed}; rerun with PROJECTED_BFGS_SEED=${baseSeed})`, () => {
  it("stops by scipy's rule between Σ a_i (x_i − c_i)²'s minimum in the box and the start, within gtol's gap at a gtol stop", () => {
    assertStopsWellFrom(baseSeed);
  });

  it("does so at the seeds a fixed gap above the minimum once failed", () => {
    PINNED_SEEDS.forEach(assertStopsWellFrom);
  });
});

// s·y = 2E154, whose square overflows; the exact update is 2E-154 (V = 1 − (y / s·y)·s = 0, leaving s² / s·y).
const HUGE_SLOPE_CHANGE = 1e154;
const TINY_INVERSE = 2e-154;
// y·y = 2¹⁰⁴⁰ overflows, where the scale is 2⁻⁵²⁰; and with s = 2⁻⁵⁰⁰, y = 2⁻⁵⁶⁰, y·y underflows to 0 while s·y = 2⁻¹⁰⁶⁰
// is a subnormal above L-BFGS-B's skip (g·s = 2⁻¹¹⁰⁰ underflows to 0), where the scale is 2⁶⁰. Either way the
// untouched second coordinate keeps the scaled diagonal, and the first gets s² / s·y, the same value.
const LARGE_EXPONENT = 520;
const SMALL_STEP_EXPONENT = 500;
const SMALL_SLOPE_EXPONENT = 560;
const TINY_GRADIENT_EXPONENT = 600;
const SCALE_EXPONENT = 60;
// 1 + 1 − 2 in the expanded form, where the exact update is s² / s·y = 2⁻⁵⁴.
const LARGE_SLOPE_CHANGE = 2 ** 54;

describe("the BFGS update at the edges of the doubles", () => {
  it("keeps its sign and value where s·y squared would overflow and the expanded form cancels", () => {
    [false, true].forEach((learned) => {
      const { inverse } = bfgsUpdated({ inverse: [[1]], learned }, [2], [HUGE_SLOPE_CHANGE], [-HUGE_SLOPE_CHANGE]);
      const value = inverse[0]?.[0] ?? 0;
      assert.ok(Math.abs(value - TINY_INVERSE) <= 1e-12 * TINY_INVERSE, `learned ${learned}: ${value}`);
    });
  });

  it("scales the first update by s·y / y·y where y·y alone would overflow or underflow", () => {
    [
      { s: [1, 0], y: [2 ** LARGE_EXPONENT, 0], gradient: [-1, 0], scale: 2 ** -LARGE_EXPONENT },
      { s: [2 ** -SMALL_STEP_EXPONENT, 0], y: [2 ** -SMALL_SLOPE_EXPONENT, 0], gradient: [-(2 ** -TINY_GRADIENT_EXPONENT), 0], scale: 2 ** SCALE_EXPONENT },
    ].forEach(({ s, y, gradient, scale }) => {
      const { inverse } = bfgsUpdated(
        {
          inverse: [
            [1, 0],
            [0, 1],
          ],
          learned: false,
        },
        s,
        y,
        gradient,
      );
      [inverse[0]?.[0] ?? 0, inverse[1]?.[1] ?? 0].forEach((value, i) => assert.ok(Math.abs(value - scale) <= 1e-12 * scale, `${scale} [${i}]: ${value}`));
    });
  });

  it("keeps the whole update where the expanded form would cancel it to 0", () => {
    const { inverse } = bfgsUpdated({ inverse: [[1]], learned: true }, [1], [LARGE_SLOPE_CHANGE], [-1]);
    const value = inverse[0]?.[0] ?? 0;
    assert.ok(Math.abs(value - 1 / LARGE_SLOPE_CHANGE) <= 1e-12 / LARGE_SLOPE_CHANGE, `${value}`);
  });
});

// scipy's maxiter and maxfun.
const MAX_ITERATIONS = 15000;
const MAX_EVALUATIONS = 15000;
const UNBOUNDED = { lower: [-Infinity], upper: [Infinity] };
// A share of the value well past ftol's 1e7·ε.
const PAST_FTOL_SHARE = 1e-6;

describe("scipy's stopping rules, re-checked from outside the search", () => {
  it("holds at each kind of stop the search makes, a spent budget at a bound included", () => {
    assert.equal(ruleHolds(projectedBfgs(diagonalQuadratic([1, 3], [2, -1]), [0, 0], WIDE), diagonalQuadratic([1, 3], [2, -1]), WIDE), true, "gtol");
    assert.equal(ruleHolds(projectedBfgs(shallow, [FAR_START], UNBOUNDED), shallow, UNBOUNDED), true, "ftol");
    const repeated = repeatedRecording([]);
    assert.equal(ruleHolds(projectedBfgs(repeated, [FAR_START], REPEAT_BOX), repeated, REPEAT_BOX), true, "line search");
    const toTheEnd = { lower: [0], upper: [SCIPY_RAMP_END] };
    const atBound = projectedBfgs(ramp, [0], toTheEnd);
    assert.deepEqual([atBound.stop, atBound.x], ["budget", [SCIPY_RAMP_END]]);
    assert.equal(ruleHolds(atBound, ramp, toTheEnd), true, "a budget spent at a bound, no slope left");
  });

  it("would catch a converged stop that is unsettled, past its tolerance, or within a spent budget", () => {
    const quadratic = diagonalQuadratic([1, 3], [2, -1]);
    const atGtol = projectedBfgs(quadratic, [0, 0], WIDE);
    const atFtol = projectedBfgs(shallow, [FAR_START], UNBOUNDED);
    assert.equal(ruleHolds({ ...atGtol, settled: false }, quadratic, WIDE), false, "gtol unsettled");
    assert.equal(ruleHolds({ ...atFtol, settled: false }, shallow, UNBOUNDED), false, "ftol unsettled");
    assert.equal(ruleHolds({ ...atFtol, stop: "gtol" }, shallow, UNBOUNDED), false, "gtol with the slope past it");
    assert.equal(ruleHolds({ ...atFtol, previousValue: atFtol.value * (1 + PAST_FTOL_SHARE) }, shallow, UNBOUNDED), false, "a decrease past ftol");
    assert.equal(ruleHolds({ ...atFtol, previousValue: null }, shallow, UNBOUNDED), false, "ftol without a step");
    assert.equal(ruleHolds({ ...atGtol, iterations: MAX_ITERATIONS }, quadratic, WIDE), false, "gtol after the budget ran out");
  });

  it("would catch a budget not spent, and a line search that does not fail when run again", () => {
    const atFtol = projectedBfgs(shallow, [FAR_START], UNBOUNDED);
    const unsettled = { ...atFtol, settled: false };
    assert.equal(ruleHolds({ ...unsettled, stop: "budget" }, shallow, UNBOUNDED), false, "budget unspent");
    assert.equal(ruleHolds({ ...unsettled, stop: "line search" }, shallow, UNBOUNDED), false, "ftol relabelled a failed line search");
    const start = { x: [FAR_START], value: shallow([FAR_START]).value, previousValue: null, iterations: 0, evaluations: 1, evaluationsAtLastStep: 1 };
    assert.equal(ruleHolds({ ...start, settled: false, stop: "line search" }, shallow, UNBOUNDED), false, "aborted at the start");
    const repeated = repeatedRecording([]);
    const failed = projectedBfgs(repeated, [FAR_START], REPEAT_BOX);
    assert.equal(ruleHolds({ ...failed, settled: true }, repeated, REPEAT_BOX), false, "a failed line search reported settled");
    assert.equal(ruleHolds({ ...failed, iterations: MAX_ITERATIONS }, repeated, REPEAT_BOX), false, "a line search after the budget ran out");
    const quadratic = diagonalQuadratic([1, 3], [2, -1]);
    const atGtol = projectedBfgs(quadratic, [0, 0], WIDE);
    assert.equal(ruleHolds({ ...atGtol, settled: false, stop: "line search" }, quadratic, WIDE), false, "a line search within gtol");
  });

  it("holds at a line search that fails past maxfun, which scipy checks only after an accepted step", () => {
    const box = { lower: [0], upper: [RAMP_UPPER] };
    const crossed = projectedBfgs(kinked, [0], box);
    assert.deepEqual(crossed, {
      x: [SCIPY_KINKED_END],
      value: -SCIPY_KINKED_END,
      settled: false,
      stop: "line search",
      previousValue: -8320000000001,
      iterations: SCIPY_KINKED_STEPS,
      evaluations: SCIPY_KINKED_CALLS,
      evaluationsAtLastStep: SCIPY_KINKED_CALLS_AT_LAST_STEP,
    });
    assert.equal(ruleHolds(crossed, kinked, box), true, "maxfun crossed by the failed line search");
    assert.equal(ruleHolds({ ...crossed, evaluationsAtLastStep: MAX_EVALUATIONS + 1 }, kinked, box), false, "maxfun crossed before it");
    assert.equal(ruleHolds({ ...crossed, iterations: MAX_ITERATIONS }, kinked, box), false, "maxiter reached before it");
    assert.equal(ruleHolds({ ...crossed, evaluationsAtLastStep: MAX_EVALUATIONS }, kinked, box), true, "maxfun reached, not exceeded, before it");
    assert.equal(ruleHolds({ ...crossed, stop: "budget" }, kinked, box), false, "relabelled a budget spent by the failed line search");
    assert.equal(ruleHolds({ ...crossed, previousValue: crossed.value + 1 }, kinked, box), false, "a last step within ftol, which stops first");
  });
});
