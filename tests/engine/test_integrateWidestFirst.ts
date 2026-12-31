// integrateWidestFirst halves the piece whose rules disagree most first (#1039): where integrate's budget suffices it
// answers integrate's bits, and where a first piece no halving settles spends that budget, it still refines the rest.
// Generated cases print their seed; rerun one with WIDEST_FIRST_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { forTrials, type Random } from "./seededRandom.ts";
import { integrate, integrateWidestFirst } from "../../src/engine/functions/quadrature.ts";

const SEED = Number(process.env["WIDEST_FIRST_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 200;
const RELATIVE = 1e-12;
// Peaks no narrower than this stay well inside integrate's budget.
const NARROWEST_PEAK = 1e-2;
// A first piece's rules sample this much of a fast oscillation at their nodes, so no halving settles them.
const NOISE = 1e-6;
const NOISE_FREQUENCY = 1e9;
const NOISE_LEVEL = 1e-3;
const PEAK_CENTRE = 2.5;
const PEAK_WIDTH = 0.003;
// The noise's sampled share of the answer, far below the peak integrate leaves at its first estimate.
const NOISY_AGREEMENT = 1e-10;

// Integrate's budget of pieces, filled by this many units each halved once, and one settled unit after them.
const STEPPED_UNITS = 1333;
const HALF = 0.5;

type Case = [(x: number) => number, number[]];
const smooth = (random: Random): Case => {
  const k = 1 + random() * 20;
  return [(x) => Math.exp(-k * x * x) * Math.cos(k * x), [-1, 0, random(), 2]];
};
const peak = (random: Random): Case => {
  const [centre, width] = [random(), NARROWEST_PEAK * 10 ** (random() * 2)];
  return [(x) => Math.exp(-(((x - centre) / width) ** 2)), [0, random(), 1]];
};

describe("integrateWidestFirst", () => {
  it(`answers integrate's bits where the budget suffices (seed ${SEED}; rerun with WIDEST_FIRST_SEED=${SEED})`, () => {
    [smooth, peak].forEach((make) =>
      forTrials(SEED, TRIALS, (random) => {
        const [f, breaks] = make(random);
        assert.ok(Object.is(integrateWidestFirst(f, breaks, RELATIVE), integrate(f, breaks, RELATIVE)), `${make.name} over ${breaks.join(", ")}`);
      }),
    );
  });

  it("answers integrate's bits for a tree that fills the budget, a settled first piece last", () => {
    // Each stepped unit is halved once, three pieces; with the settled last unit they fill the budget exactly.
    const breaks = Array.from({ length: STEPPED_UNITS + 2 }, (_, i) => i);
    const f = (x: number): number => Number(x < STEPPED_UNITS && x % 1 < HALF);
    assert.ok(Object.is(integrateWidestFirst(f, breaks, RELATIVE), integrate(f, breaks, RELATIVE)));
    assert.equal(integrate(f, breaks, RELATIVE), STEPPED_UNITS * HALF);
  });

  it("refines a later peak when a first piece no halving settles spends the budget", () => {
    const f = (x: number): number =>
      (x < 1 ? NOISE_LEVEL * (1 + NOISE * Math.sin(NOISE_FREQUENCY * x)) : 0) + Math.exp(-(((x - PEAK_CENTRE) / PEAK_WIDTH) ** 2));
    const exact = NOISE_LEVEL + PEAK_WIDTH * Math.sqrt(Math.PI);
    const breaks = [0, 1, 2, 3];
    assert.ok(Math.abs(integrateWidestFirst(f, breaks, RELATIVE) - exact) <= NOISY_AGREEMENT * exact);
    assert.ok(Math.abs(integrate(f, breaks, RELATIVE) - exact) > exact, "depth first leaves the peak at its first estimate");
  });
});
