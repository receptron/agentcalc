// Pooled cells at DL's τ², a long exact fraction, bracketed between short ones: they must be the cells pooled
// at the exact fraction itself, which is affordable for a few studies.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { anyDouble, forTrials } from "./seededRandom.ts";
import { cochranQ, dlTau2, exactStudies, ZERO } from "../../src/engine/functions/meta-pooling-math.ts";
import { cellsAt, cellsBetween, cellsNear } from "../../src/engine/functions/pooled-cells-math.ts";
import { ratio, unitsOf } from "../../src/engine/functions/exactRational.ts";

const seed = Number(process.env["POOLED_CELLS_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 40;
const MAX_STUDIES = 6;
const SPREADS = [4, 40, 300];
const CRITICAL = 1.9599639845400545;

describe("cellsNear", () => {
  it("pools at 0 and at a double exactly, worked by hand", () => {
    // Variances 2 (or 1.25 + 0.75): Σw = 1, so the mean is 2 and the ends 2 ∓ z, each one rounding of an exact value.
    const expected = { mean: 2, lower: 2 - CRITICAL, upper: 2 + CRITICAL, shares: [0.5, 0.5] };
    assert.deepEqual(cellsNear(exactStudies([1, 3], [2, 2]), ZERO, CRITICAL), expected);
    assert.deepEqual(cellsNear(exactStudies([1, 3], [1.25, 1.25]), ratio(unitsOf(0.75), 1n), CRITICAL), expected);
    // Weights 1 and 1/3: the mean is (0 + 1)/(4/3) = 0.75, the shares 3/4 and 1/4.
    const unequal = cellsNear(exactStudies([0, 3], [1, 3]), ZERO, CRITICAL);
    assert.deepEqual([unequal?.mean, unequal?.shares], [0.75, [0.75, 0.25]]);
  });

  it("settles a random mean exactly halfway between two doubles exactly, and past the budget not at all", () => {
    // Four studies of equal variance v: the mean is the halfway point at every τ², and DL's τ² is 4/3 − v, no
    // fraction over a power of two, so no bracket decides it: pooled exactly it ties to the even double, and
    // past the budget nothing tells it from a value beside it. 1e16 is even, 1e16 + 2 odd, 1e16 + 4 even.
    [
      [1e16, 1e16 + 2, 1e16],
      [1e16 + 2, 1e16 + 4, 1e16 + 4],
    ].forEach(([below = 0, above = 0, even = 0]) => {
      const studies = exactStudies([below, above, below, above], [0.1, 0.1, 0.1, 0.1]);
      const tau2 = dlTau2(studies, cochranQ(studies, ZERO));
      assert.equal(cellsNear(studies, tau2, CRITICAL)?.mean, even);
      assert.equal(cellsNear(studies, tau2, CRITICAL, 0n), undefined);
    });
  });

  it("brackets a vanishing τ² from 0, its digits however many", () => {
    // Pooling at 2^−(2^28) units directly would multiply denominators of hundreds of millions of digits each.
    const studies = exactStudies([1, 3, -2, 5], [1, 2, 3, 5]);
    const vanishing = ratio(1n, 1n << (1n << 28n));
    assert.deepEqual(cellsNear(studies, vanishing, CRITICAL), cellsAt(studies, ZERO, CRITICAL));
  });

  it("keeps the cancellation that a rounded τ² loses", () => {
    // A = 2^150, B = 2^300, effects −A, B, variances 1, B²: DL's τ² is AB + (B − 1)/2 and the random mean
    // (1 − B)/(2(A + B)) rounds to −0.5; pooled at AB it would be −1.
    const studies = exactStudies([-(2 ** 150), 2 ** 300], [1, 2 ** 600]);
    assert.equal(cellsNear(studies, dlTau2(studies, cochranQ(studies, ZERO)), CRITICAL)?.mean, -0.5);
  });

  it(`bounds hold the cells pooled at any τ² between (seed ${seed}; rerun with POOLED_CELLS_SEED=${seed})`, () => {
    forTrials(seed, TRIALS, (random) => {
      const count = 2 + Math.floor(random() * (MAX_STUDIES - 1));
      const effects = Array.from({ length: count }, () => anyDouble(random, SPREADS[0] ?? 4));
      const studies = exactStudies(
        effects,
        Array.from({ length: count }, () => Math.abs(anyDouble(random, SPREADS[0] ?? 4))),
      );
      const [low, middle, high] = [0.25, 0.5 + random(), 4].map((tau2) => ratio(unitsOf(tau2), 1n));
      const [least, most] = cellsBetween(studies, low ?? ZERO, high ?? ZERO, CRITICAL);
      const inside = cellsAt(studies, middle ?? ZERO, CRITICAL);
      (["mean", "lower", "upper"] as const).forEach((cell) => assert.ok(least[cell] <= inside[cell] && inside[cell] <= most[cell], cell));
      inside.shares.forEach((share, index) => assert.ok((least.shares[index] ?? 1) <= share && share <= (most.shares[index] ?? 0), `share ${index}`));
    });
  });

  it(`is the cells pooled at DL's exact τ² (seed ${seed}; rerun with POOLED_CELLS_SEED=${seed})`, () => {
    forTrials(seed, TRIALS, (random) => {
      const count = 2 + Math.floor(random() * (MAX_STUDIES - 1));
      const spread = SPREADS[Math.floor(random() * SPREADS.length)] ?? 4;
      const effects = Array.from({ length: count }, () => anyDouble(random, spread));
      const variances = Array.from({ length: count }, () => Math.abs(anyDouble(random, spread)));
      const studies = exactStudies(effects, variances);
      const tau2 = dlTau2(studies, cochranQ(studies, ZERO));
      assert.deepEqual(cellsNear(studies, tau2, CRITICAL), cellsAt(studies, tau2, CRITICAL));
    });
  });
});
