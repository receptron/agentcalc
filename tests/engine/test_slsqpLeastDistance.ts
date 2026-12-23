import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  dualSpread,
  freeCount,
  isColumnUnrepresentable,
  isDenominatorLost,
  isLeastDistanceUnresolved,
  leastDistanceSquared,
  metricSquared,
} from "../../src/engine/functions/slsqp-least-distance-math.ts";
import { identityFactor } from "../../src/engine/functions/ldl-factor-math.ts";
import type { Step, SubproblemInput } from "../../src/engine/functions/slsqp-subproblem-math.ts";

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

const stepOf = (d: number[], inequalityMultipliers: number[]): Step => ({ d, relaxation: 0, inequalityMultipliers, equalityMultipliers: [] });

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

describe("isColumnUnrepresentable", () => {
  it("is true where h's terms' sizes overflow when summed, though each product is finite and h is 0", () => {
    const t = 2 ** 26;
    const terms = (size: number): boolean => isColumnUnrepresentable(oneRow([-t, -t, -t, -t], [size, size, -size, -size], 0), [t, t, t, t]);
    assert.equal(terms(2 ** 997), true);
    assert.equal(terms(2 ** 995), false);
  });

  it("is true where the row's length times the step's overflows, though every product in these coordinates is 0", () => {
    const rotated = (size: number): boolean => isColumnUnrepresentable(oneRow([0, 0, -1, -1], [size, 0, 0, 0], 0), [0, 0, 2 ** 26, 2 ** 26]);
    assert.equal(rotated(2 ** 1001), true);
    assert.equal(rotated(2 ** 995), false);
  });

  it("is true where the plain row times the step overflows, though the pair through the learned factor stays finite", () => {
    const plain = (size: number): boolean =>
      isColumnUnrepresentable(
        {
          ...oneRow([0, 0], [size, 0], 0),
          curvature: {
            lower: [
              [1, 0],
              [0, 1],
            ],
            diagonal: [2 ** 80, 2 ** -80],
          },
        },
        [0, 2 ** 30],
      );
    assert.equal(plain(2 ** 1000), true);
    assert.equal(plain(2 ** 990), false);
  });

  it("is true where the row through E⁻¹ times the step through E overflows, though the plain pair stays finite", () => {
    const learned = (size: number): boolean =>
      isColumnUnrepresentable(
        {
          ...oneRow([0, 0], [size, 0], 0),
          curvature: {
            lower: [
              [1, 0],
              [2 ** 20, 1],
            ],
            diagonal: [1, 1],
          },
        },
        [0, 2 ** 26],
      );
    assert.equal(learned(2 ** 979), true);
    assert.equal(learned(2 ** 950), false);
  });
});

describe("isColumnUnrepresentable: the column's headroom", () => {
  it("is true where a row's least-distance column [g·E⁻¹, h] comes within the headroom of overflow", () => {
    assert.equal(isColumnUnrepresentable(oneRow([1, 0], [-1.4e308, 0], 0), [-1, 0]), true);
    assert.equal(isColumnUnrepresentable(oneRow([1, 0], [-1.4e300, 0], 0), [-1, 0]), false);
    assert.equal(isColumnUnrepresentable(oneRow([1, 0], [1, 0], 1e308), [0, 0]), true);
  });

  it("reads the row through the factor: a small pivot magnifies it", () => {
    const flat = {
      ...oneRow([1, 0], [1e160, 0], 0),
      curvature: {
        lower: [
          [1, 0],
          [0, 1],
        ],
        diagonal: [1e-300, 1],
      },
    };
    assert.equal(isColumnUnrepresentable(flat, [0, 0]), true);
    assert.equal(isColumnUnrepresentable({ ...flat, curvature: identityFactor(2) }, [0, 0]), false);
  });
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

describe("isDenominatorLost", () => {
  it("is lost where a met row blocks a step of 2^30, which no retry can relax", () => {
    assert.equal(isDenominatorLost(oneRow([0, -(2 ** 30)], [0, 1], 0), stepOf([0, 0], [2 ** 30])), true);
    assert.equal(isDenominatorLost(oneRow([0, -(2 ** 30)], [0, 1], 1e-6), stepOf([0, -1e-6], [2 ** 30])), true);
  });

  it("is resolved where the step is near the free one", () => {
    assert.equal(isDenominatorLost(oneRow([0, -(2 ** 20)], [0, 1], 0), stepOf([0, 0], [2 ** 20])), false);
  });

  it("is lost on the first attempt even where scipy's retry could relax the row", () => {
    // Only a step of 1E10 meets the row 1 + 1E-10·d ≤ 0.
    assert.equal(isDenominatorLost(oneRow([0], [1e-10], 1), stepOf([-1e10], [0])), true);
  });
});

describe("metricSquared", () => {
  it("is aᵀ·B·a for B = L·D·Lᵀ", () => {
    assert.equal(metricSquared(identityFactor(2), [3, 4]), 25);
    assert.equal(
      metricSquared(
        {
          lower: [
            [1, 0],
            [2, 1],
          ],
          diagonal: [1, 3],
        },
        [1, 1],
      ),
      3 * 3 + 3 * 1,
    );
  });

  it("keeps the distance a rounded product with B would cancel away", () => {
    const t = 1.2 * 2 ** 82;
    const curvature = {
      lower: [
        [1, 0],
        [1.7, 1],
      ],
      diagonal: [1, 2 ** -124],
    };
    const d = [-1.7 * t, t];
    assert.ok(metricSquared(curvature, d) > 6e17);
    assert.ok(isLeastDistanceUnresolved(metricSquared(curvature, d), 2));
  });
});

describe("dualSpread", () => {
  it("sums |row value at the equality-only step × multiplier|", () => {
    assert.equal(dualSpread(oneRow([0, -8], [0, 1], 0), stepOf([0, 0], [8])), 64);
  });

  it("adds the box sides the step rests on, with the multipliers stationarity leaves", () => {
    const boxed = { ...oneRow([0, -8], [0, 0], -1), box: [FREE, { lower: -1, upper: 2 }] };
    assert.equal(dualSpread(boxed, stepOf([0, 2], [0])), (8 - 2) * 6);
  });

  it("counts a side the solve held though d stops a rounding inside it, and no side it did not hold", () => {
    const boxed = { ...oneRow([0, -8], [0, 0], -1), box: [FREE, { lower: -1, upper: 2 }] };
    const inside = stepOf([0, 2 - 2 ** -51], [0]);
    assert.equal(dualSpread(boxed, { ...inside, heldSides: [undefined, "upper"] }), (8 - 2) * (8 - (2 - 2 ** -51)));
    assert.equal(dualSpread(boxed, { ...inside, heldSides: [undefined, undefined] }), 0);
    assert.equal(dualSpread(boxed, inside), 0);
    const aboveLower = stepOf([0, -1 + 2 ** -52], [0]);
    assert.equal(dualSpread(boxed, { ...aboveLower, heldSides: [undefined, "lower"] }), 9 * Math.abs(-1 + 2 ** -52 - 8));
    assert.equal(dualSpread(boxed, aboveLower), 0);
  });

  it("widens the rounding where the terms of hᵀy cancel", () => {
    assert.equal(isLeastDistanceUnresolved(2 ** 41, 3), false);
    assert.equal(isLeastDistanceUnresolved(2 ** 41, 3, 16384), true);
    assert.equal(isLeastDistanceUnresolved(2 ** 41, 3, Number.NaN), true);
  });
});
