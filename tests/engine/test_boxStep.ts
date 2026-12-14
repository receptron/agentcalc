// L-BFGS-B's search line inside a box: hand-worked directions, the step to the nearest bound, edge inputs, and
// generated boxes whose every line must stay inside and descend.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { boxedDirection, clampedIntoBox, largestFeasibleStep } from "../../src/engine/functions/box-step-math.ts";
import { dot } from "../../src/engine/functions/linear-algebra-math.ts";
import { forTrials } from "./seededRandom.ts";

const UNIT = { lower: [-1, -1], upper: [1, 1] };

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

describe(`generated boxes (seed ${baseSeed}; rerun with BOX_STEP_SEED=${baseSeed})`, () => {
  it("gives a line that descends and stays inside for every step up to 1, which reaches the projected point", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const size = 1 + Math.floor(random() * MAX_SIZE);
      const draw = (): number[] => Array.from({ length: size }, () => (random() - HALF) * RANGE);
      const [a, b] = [draw(), draw()];
      const box = { lower: a.map((value, i) => Math.min(value, b[i] ?? value)), upper: a.map((value, i) => Math.max(value, b[i] ?? value)) };
      const x = clampedIntoBox(draw(), box);
      const [gradient, p] = [draw(), draw()];
      const d = boxedDirection(x, gradient, p, box);
      if (d === null) return;
      assert.ok(dot(gradient, d) < 0, `seed ${baseSeed}: ascent`);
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
