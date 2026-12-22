import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  augmentedSubproblem,
  freeCount,
  isDenominatorLost,
  isLeastDistanceUnresolved,
  leastDistanceSquared,
} from "../../src/engine/functions/slsqp-least-distance-math.ts";
import { identityFactor } from "../../src/engine/functions/ldl-factor-math.ts";
import type { SubproblemInput } from "../../src/engine/functions/slsqp-subproblem-math.ts";

// The squared distance at which fac = 1/(1 + ‖z‖²) meets the rounding share for `coordinates`.
const edge = (coordinates: number): number => 1 / (4 * Number.EPSILON * (coordinates + 1)) - 1;

describe("isLeastDistanceUnresolved", () => {
  it("resolves no distance, small distances, and distances short of the rounding share", () => {
    [0, -0, 1, 2 ** 20, 2 ** 40, edge(2) / 2].forEach((distance) => assert.equal(isLeastDistanceUnresolved(distance, 2), false, String(distance)));
  });

  it("does not resolve the distance exactly at the share", () => {
    assert.equal(1 / (1 + edge(2)), 12 * Number.EPSILON);
    assert.equal(isLeastDistanceUnresolved(edge(2), 2), true);
  });

  it("does not resolve distances at or past the share, nor one that is infinite", () => {
    [edge(2) * 2, 2 ** 60, Number.MAX_VALUE, Infinity].forEach((distance) => assert.equal(isLeastDistanceUnresolved(distance, 2), true, String(distance)));
  });

  it("widens the share with the coordinates", () => {
    const between = (edge(1) + edge(9)) / 2;
    assert.equal(isLeastDistanceUnresolved(between, 1), false);
    assert.equal(isLeastDistanceUnresolved(between, 9), true);
  });

  it("counts a rounded negative distance as 0 and a distance that is not a number as unresolved", () => {
    assert.equal(isLeastDistanceUnresolved(-1e-300, 2), false);
    assert.equal(isLeastDistanceUnresolved(-1, 0), false);
    assert.equal(isLeastDistanceUnresolved(Number.NaN, 2), true);
  });
});

const FREE = { lower: -Infinity, upper: Infinity };

/** One inequality row c + g·d ≤ 0 over identity curvature and f's gradient. */
const oneRow = (gradient: number[], row: number[], value: number, box = gradient.map(() => FREE)): SubproblemInput => ({
  curvature: identityFactor(gradient.length),
  gradient,
  box,
  inequalityValues: [value],
  inequalityGradients: [row],
  equalityValues: [],
  equalityGradients: [],
});

describe("freeCount", () => {
  it("counts coordinates the box leaves free, a missing side as free", () => {
    assert.equal(freeCount([], 3), 3);
    assert.equal(
      freeCount(
        [
          { lower: 0, upper: 0 },
          { lower: -1, upper: 1 },
        ],
        3,
      ),
      2,
    );
    assert.equal(freeCount([{ lower: 2, upper: 1 }], 1), 0);
    assert.equal(freeCount([], 0), 0);
  });
});

describe("leastDistanceSquared", () => {
  it("is the squared distance from the step the equalities alone give", () => {
    assert.equal(leastDistanceSquared(oneRow([0, -8], [0, 1], 0), [0, 0]), 64);
    assert.equal(leastDistanceSquared(oneRow([0, -8], [0, 1], 0), [0, 8]), 0);
  });

  it("holds fixed coordinates where the equalities alone are solved", () => {
    const fixed = oneRow([-8, 0], [0, 1], 0, [{ lower: 0, upper: 0 }, FREE]);
    assert.equal(leastDistanceSquared(fixed, [0, 0]), 0);
  });

  it("is not a number where the equalities alone cannot be met", () => {
    const contradictory: SubproblemInput = { ...oneRow([0], [0], -1), equalityValues: [1, 2], equalityGradients: [[1], [1]] };
    assert.ok(Number.isNaN(leastDistanceSquared(contradictory, [0])));
  });
});

describe("augmentedSubproblem", () => {
  it("adds δ in [0, 1], weighed by 100 squared, relaxing violated inequalities and every equality", () => {
    const input: SubproblemInput = {
      ...oneRow([1, 2], [3, 4], 5),
      inequalityValues: [5, -6],
      inequalityGradients: [
        [3, 4],
        [7, 8],
      ],
      equalityValues: [9],
      equalityGradients: [[1, 1]],
    };
    const retry = augmentedSubproblem(input);
    assert.deepEqual(retry.curvature.diagonal, [1, 1, 10000]);
    assert.deepEqual(retry.curvature.lower[2], [0, 0, 1]);
    assert.deepEqual(retry.gradient, [1, 2, 0]);
    assert.deepEqual(retry.box[2], { lower: 0, upper: 1 });
    assert.deepEqual(retry.inequalityGradients, [
      [3, 4, -5],
      [7, 8, -0],
    ]);
    assert.deepEqual(retry.equalityGradients, [[1, 1, -9]]);
  });

  it("fills a short box with free sides", () => {
    assert.deepEqual(augmentedSubproblem(oneRow([1, 2], [3, 4], 0, [])).box, [FREE, FREE, { lower: 0, upper: 1 }]);
  });
});

describe("isDenominatorLost", () => {
  it("is lost where a met row blocks a step of 2^30, which no retry can relax", () => {
    assert.equal(isDenominatorLost(oneRow([0, -(2 ** 30)], [0, 1], 0), [0, 0]), true);
    assert.equal(isDenominatorLost(oneRow([0, -(2 ** 30)], [0, 1], 1e-6), [0, -1e-6]), true);
  });

  it("is resolved where the step is near the free one, or where relaxing a violated row brings it near", () => {
    assert.equal(isDenominatorLost(oneRow([0, -(2 ** 20)], [0, 1], 0), [0, 0]), false);
    // Only a step of 1E10 meets the row 1 + 1E-10·d ≤ 0; δ = 1 relaxes it away.
    assert.equal(isDenominatorLost(oneRow([0], [1e-10], 1), [-1e10]), false);
  });
});
