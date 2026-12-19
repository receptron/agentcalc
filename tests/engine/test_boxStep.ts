// L-BFGS-B's search line inside a box: hand-worked directions, the step to the nearest bound, edge inputs, and
// generated boxes whose every line must stay inside and descend.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { boxedDirection, boxedLine, clampedIntoBox, largestFeasibleStep, lineStepRange } from "../../src/engine/functions/box-step-math.ts";
import { dot } from "../../src/engine/functions/linear-algebra-math.ts";
import { forTrials, pick } from "./seededRandom.ts";

const UNIT = { lower: [-1, -1], upper: [1, 1] };
// |d| = 1.5 · 2¹⁰²³ · √2 passes the largest double, while 1 / |d| ≈ 5.2E-309 is a subnormal one.
const HUGE_MANTISSA = 1.5;
const HUGE_EXPONENT = 1023;
const HUGE_ENTRY = HUGE_MANTISSA * 2 ** HUGE_EXPONENT;
// Below half the spacing of the doubles at 1, so 1 minus a step to it rounds to the step's length.
const TINY_BOUND = 2 ** -54;

describe("the step's point projected into the box", () => {
  it("runs to the bound the whole step overshoots, the other coordinate as stepped", () => {
    assert.deepEqual(boxedDirection([0, 0], [4, -1], [-4, 0.5], UNIT), [-1, 0.5]);
  });

  it("keeps a step that stays inside as it is", () => {
    assert.deepEqual(boxedDirection([0, 0], [1, 1], [-0.5, -0.25], UNIT), [-0.5, -0.25]);
  });

  it("cuts the step short at the first bound where the projection would climb", () => {
    // g·p = 2 − 6 descends, but P(x + p) − x = [2, −0.5] climbs (2 − 1.5); a quarter of p reaches x₂'s bound.
    const d = boxedDirection([0, 0], [1, 3], [2, -2], { lower: [-1, -0.5], upper: [10, 1] });
    assert.deepEqual(d, [0.5, -0.5]);
  });

  it("keeps the endpoint as projected, where x + d would round away from it", () => {
    const far = 2 ** 54;
    const line = boxedLine([far], [1], [-2 * far], { lower: [-1], upper: [far] });
    assert.deepEqual(line?.endpoint, [-1]);
    assert.notEqual(far + (line?.direction[0] ?? 0), -1);
    assert.deepEqual(boxedLine([0, 0], [1, 3], [2, -2], { lower: [-1, -0.5], upper: [10, 1] })?.endpoint, [0.5, -0.5]);
  });

  it("puts the coordinate that cuts the step short on its bound, where x + share·p rounds away from it", () => {
    // P(x + p) − x = [−1, 2] climbs (−1 + 1.5); half of p reaches x₁'s bound −2⁻⁵⁴, but 1 + 0.5·(−2) is 0.
    const line = boxedLine([1, 0], [1, 0.75], [-2, 2], { lower: [-TINY_BOUND, -1], upper: [1, 3] });
    assert.deepEqual(line?.direction, [-1, 1]);
    assert.deepEqual(line?.endpoint, [-TINY_BOUND, 1]);
  });

  it("takes the cut-short direction from the endpoint, and none where rounding turns that uphill", () => {
    // A quarter of p is [1, 0.5, 2] with slope −0.25, but 2⁵⁴ + 1 rounds to 2⁵⁴: the endpoint moves [0, 0.5, 2], slope +0.75.
    const far = 2 ** 54;
    const box = { lower: [0, -10, -10], upper: [far + 8, 10, 2] };
    assert.equal(boxedLine([far, 0, 0], [-1, 2.5, -0.25], [4, 2, 8], box), null);
    // Here the projection climbs (−40 + 80 − 22) and the endpoint's move descends (20 − 22).
    assert.deepEqual(boxedLine([far, 0, 0], [-10, 40, -11], [4, 2, 8], box), { direction: [0, 0.5, 2], endpoint: [far, 0.5, 2] });
  });

  it("is null when no step along p descends", () => {
    assert.equal(boxedDirection([0, 0], [1, 1], [1, 1], UNIT), null);
    assert.equal(boxedDirection([1, 1], [-1, -1], [1, 1], UNIT), null);
  });
});

describe("the largest step inside the box", () => {
  it("is the step to the nearest bound along d, capped", () => {
    assert.equal(largestFeasibleStep([0, 0.5], [2, 1], UNIT, 1e10), 0.5);
    assert.equal(largestFeasibleStep([0, 0], [0, 0], UNIT, 7), 7);
    assert.equal(largestFeasibleStep([0], [1], { lower: [], upper: [] }, 7), 7);
  });

  it("is 0 from a bound d pushes through, and never negative", () => {
    assert.equal(largestFeasibleStep([1, 0], [1, 0], UNIT, 1e10), 0);
    assert.equal(largestFeasibleStep([1.5], [1], { lower: [-1], upper: [1] }, 1e10), 0);
  });

  it("clamps each coordinate into its bounds, leaving a missing bound open", () => {
    assert.deepEqual(clampedIntoBox([-5, 5, 0.5], { lower: [-1, -1], upper: [1, 1] }), [-1, 1, 0.5]);
    assert.deepEqual(clampedIntoBox([-2, 5], { lower: [0], upper: [] }), [0, 5]);
    assert.deepEqual(clampedIntoBox([5, -5], { lower: [], upper: [1] }), [1, -5]);
  });
});

describe("lnsrlb's first and largest steps", () => {
  it("starts at 1 with a largest step of 1 on the first iteration when every coordinate is bounded on both sides", () => {
    assert.deepEqual(lineStepRange([0, 0], [3, 4], UNIT, true), { first: 1, largest: 1 });
  });

  it("starts at 1 / |d| on the first iteration otherwise, within 1 if any coordinate is bounded and 1E10 if none is", () => {
    assert.deepEqual(lineStepRange([0, 0], [3, 4], { lower: [-1], upper: [] }, true), { first: 0.2, largest: 1 });
    assert.deepEqual(lineStepRange([0, 0], [0.3, 0.4], { lower: [-1], upper: [] }, true), { first: 1, largest: 1 });
    assert.deepEqual(lineStepRange([0, 0], [3, 4], { lower: [], upper: [] }, true), { first: 0.2, largest: 1e10 });
  });

  it("starts at a representable 1 / |d| where |d| itself overflows", () => {
    const { first } = lineStepRange([0, 0], [HUGE_ENTRY, HUGE_ENTRY], { lower: [], upper: [] }, true);
    const expected = (1 / HUGE_MANTISSA / Math.SQRT2) * 2 ** -HUGE_EXPONENT;
    assert.ok(first > 0 && Math.abs(first - expected) <= Number.MIN_VALUE, `${first} vs ${expected}`);
  });

  it("starts at 1 after the first iteration, up to the nearest bound and never below 1", () => {
    assert.deepEqual(lineStepRange([0, 0.5], [0.25, 0.25], UNIT, false), { first: 1, largest: 2 });
    assert.deepEqual(lineStepRange([0, 0], [3, 4], { lower: [], upper: [] }, false), { first: 1, largest: 1e10 });
    assert.deepEqual(lineStepRange([0, 0], [2, 0], UNIT, false), { first: 1, largest: 1 });
  });
});

const baseSeed = Number(process.env["BOX_STEP_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 500;
const MAX_SIZE = 4;
const RANGE = 10;
const HALF = 0.5;
const SAMPLES = [0, 0.25, 0.5, 0.75, 1];
// x + t·d recomputed in doubles may pass a bound by a rounding error of the bound's size.
const ROUNDING = 1e-12;
// A share of coordinates started on a bound, where the projection and the cut-short step differ most.
const PINNED_SHARE = 0.3;

/** A random box of 1 to MAX_SIZE coordinates, a point in it, a gradient and a step; some coordinates pinned. */
function drawCase(random: () => number): { box: { lower: number[]; upper: number[] }; x: number[]; gradient: number[]; p: number[] } {
  const size = 1 + Math.floor(random() * MAX_SIZE);
  const draw = (): number[] => Array.from({ length: size }, () => (random() - HALF) * RANGE);
  const [a, b] = [draw(), draw()];
  const box = { lower: a.map((value, i) => Math.min(value, b[i] ?? value)), upper: a.map((value, i) => Math.max(value, b[i] ?? value)) };
  const inside = clampedIntoBox(draw(), box);
  const x = inside.map((value, i) => (random() < PINNED_SHARE ? pick(random, [box.lower[i] ?? value, box.upper[i] ?? value]) : value));
  return { box, x, gradient: draw(), p: draw() };
}

/** The cut-short endpoint minus x: x + share·p clamped, with the first coordinate whose share is the smallest,
 *  when that is below 1, on its bound. */
function cutShortDirection(x: readonly number[], p: readonly number[], box: { lower: number[]; upper: number[] }, shares: readonly number[]): number[] {
  const share = Math.min(1, ...shares);
  const limiting = share < 1 ? shares.indexOf(share) : -1;
  return p.map((change, i) => {
    const bound = change > 0 ? (box.upper[i] ?? 0) : (box.lower[i] ?? 0);
    const reached = i === limiting ? bound : Math.min(Math.max((x[i] ?? 0) + change * share, box.lower[i] ?? 0), box.upper[i] ?? 0);
    return reached - (x[i] ?? 0);
  });
}

const descending = (gradient: readonly number[], d: number[]): number[] | null => (dot(gradient, d) < 0 ? d : null);

describe(`generated boxes (seed ${baseSeed}; rerun with BOX_STEP_SEED=${baseSeed})`, () => {
  it("is the projected point while that descends, else p cut short at its first bound, else none", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const { box, x, gradient, p } = drawCase(random);
      const projected = p.map((change, i) => Math.min(Math.max((x[i] ?? 0) + change, box.lower[i] ?? 0), box.upper[i] ?? 0) - (x[i] ?? 0));
      const shares = p.map((change, i) =>
        change > 0 ? ((box.upper[i] ?? 0) - (x[i] ?? 0)) / change : change < 0 ? ((box.lower[i] ?? 0) - (x[i] ?? 0)) / change : 1,
      );
      const expected = dot(gradient, projected) < 0 ? projected : descending(gradient, cutShortDirection(x, p, box, shares));
      assert.deepEqual(boxedDirection(x, gradient, p, box), expected, `seed ${baseSeed}`);
    });
  });

  it("gives a line that descends and stays inside for every step up to 1", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const { box, x, gradient, p } = drawCase(random);
      const line = boxedLine(x, gradient, p, box);
      if (line === null) return;
      const d = line.direction;
      assert.ok(dot(gradient, d) < 0, `seed ${baseSeed}: ascent`);
      const reached = line.endpoint.map((value, i) => value - (x[i] ?? 0));
      assert.ok(dot(gradient, reached) < 0, `seed ${baseSeed}: the endpoint climbs`);
      SAMPLES.forEach((t) =>
        d.forEach((change, i) => {
          const value = (x[i] ?? 0) + t * change;
          const slack = ROUNDING * Math.max(1, Math.abs(value));
          assert.ok(value >= (box.lower[i] ?? 0) - slack && value <= (box.upper[i] ?? 0) + slack, `seed ${baseSeed}: t ${t} leaves the box`);
        }),
      );
      assert.ok(largestFeasibleStep(x, d, box, Infinity) >= 1 - ROUNDING, `seed ${baseSeed}: a whole step leaves the box`);
    });
  });
});
