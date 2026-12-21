// The SLSQP subproblem's rank decision (slsqp-rank-math.ts): which differenced rows it leaves out, both ways.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { identityFactor } from "../../src/engine/functions/ldl-factor-math.ts";
import type { VariableBound } from "../../src/engine/functions/linear-program-math.ts";
import { keptRows, type RankRows } from "../../src/engine/functions/slsqp-rank-math.ts";
import { subproblemStep } from "../../src/engine/functions/slsqp-subproblem-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";

// A forward difference's error on a row of length about 1: well inside the decision's tolerance.
const NOISE = 1e-9;
const FREE: VariableBound = { lower: -Infinity, upper: Infinity };
const VALUE_TOLERANCE = 1e-9;

/** Rows with `differenced` trailing ones of each kind, over a free box of `size` unless given; g measures flat along
 *  every direction (each suspect row a twin) unless `slopeAlong` says otherwise. */
const rows = (partial: Partial<RankRows> & { size?: number }): RankRows => ({
  inequalityGradients: [],
  inequalityValues: [],
  equalityGradients: [],
  equalityValues: [],
  differenced: { inequalities: 0, equalities: 0 },
  box: Array.from({ length: partial.size ?? 2 }, () => FREE),
  valueTolerance: VALUE_TOLERANCE,
  slopeAlong: () => 0,
  ...partial,
});
const ONE_DIFFERENCED_INEQUALITY = { inequalities: 1, equalities: 0 };

describe("the rank decision leaves out a differenced row that says nothing new", () => {
  it("leaves out a gradient that is noise beside its value, as a one-sided difference of a zero slope at a bound", () => {
    const kept = keptRows(
      rows({ size: 1, box: [{ lower: 0, upper: 2 }], inequalityGradients: [[-1e-16]], inequalityValues: [1], differenced: { inequalities: 1, equalities: 0 } }),
    );
    assert.deepEqual(kept.inequalities, [false]);
  });

  it("leaves out an inequality twin of an exact equality, met or not", () => {
    [
      [0, 0],
      [-2, 2],
    ].forEach(([inequalityValue = 0, equalityValue = 0]) => {
      const kept = keptRows(
        rows({
          equalityGradients: [[1, 1]],
          equalityValues: [equalityValue],
          inequalityGradients: [[-1 - NOISE, -1 + NOISE]],
          inequalityValues: [inequalityValue],
          differenced: { inequalities: 1, equalities: 0 },
        }),
      );
      assert.deepEqual(kept, { equalities: [true], inequalities: [false] });
    });
  });

  it("leaves out coordinates the box fixes before judging, so a differenced row with 0 there twins an exact one", () => {
    const fixed = [FREE, FREE, { lower: 0, upper: 0 }];
    const differenced = { inequalities: 0, equalities: 1 };
    const kept = keptRows(
      rows({
        box: fixed,
        equalityGradients: [
          [1, 1, 1],
          [1 + NOISE, 1, 0],
        ],
        equalityValues: [0, 0],
        differenced,
      }),
    );
    assert.deepEqual(kept.equalities, [true, false]);
    const unfixed = keptRows(
      rows({
        box: [FREE, FREE, FREE],
        equalityGradients: [
          [1, 1, 1],
          [1 + NOISE, 1, 0],
        ],
        equalityValues: [0, 0],
        differenced,
      }),
    );
    assert.deepEqual(unfixed.equalities, [true, true]);
  });
});

describe("the rank decision leaves out a differenced twin of an inequality or a box side", () => {
  it("keeps the tighter of two differenced inequality twins, whichever comes first", () => {
    const twins = [
      [1, NOISE],
      [1, -NOISE],
    ];
    const differenced = { inequalities: 2, equalities: 0 };
    assert.deepEqual(keptRows(rows({ inequalityGradients: twins, inequalityValues: [0, -0.5], differenced })).inequalities, [true, false]);
    assert.deepEqual(keptRows(rows({ inequalityGradients: twins, inequalityValues: [-0.5, 0], differenced })).inequalities, [false, true]);
  });

  it("leaves out a twin of the box side x rests on, and of a differenced equality", () => {
    const onSide = keptRows(
      rows({
        box: [{ lower: 0, upper: Infinity }, FREE],
        inequalityGradients: [[-1, NOISE]],
        inequalityValues: [0],
        differenced: { inequalities: 1, equalities: 0 },
      }),
    );
    assert.deepEqual(onSide.inequalities, [false]);
    const equalTwins = keptRows(
      rows({
        equalityGradients: [
          [1, 2],
          [1 + NOISE, 2],
        ],
        equalityValues: [0.5, 0.5],
        differenced: { inequalities: 0, equalities: 2 },
      }),
    );
    assert.deepEqual(equalTwins.equalities, [true, false]);
  });
});

describe("the rank decision keeps every row that may say something", () => {
  it("keeps exact rows, however dependent, and every row when none is differenced", () => {
    const kept = keptRows(
      rows({
        equalityGradients: [
          [1, 1],
          [1, 1],
        ],
        equalityValues: [0, 0],
        inequalityGradients: [
          [-1, -1],
          [1, 0],
        ],
        inequalityValues: [0, 0],
        differenced: { inequalities: 1, equalities: 0 },
      }),
    );
    assert.deepEqual(kept, { equalities: [true, true], inequalities: [true, true] });
  });

  it("keeps a differenced row in a direction of its own, and a small gradient that is not noise beside its value", () => {
    const own = keptRows(
      rows({
        equalityGradients: [[0, 1]],
        equalityValues: [0],
        inequalityGradients: [[1, NOISE]],
        inequalityValues: [0],
        differenced: { inequalities: 1, equalities: 0 },
      }),
    );
    assert.deepEqual(own.inequalities, [true]);
    const small = keptRows(rows({ size: 1, inequalityGradients: [[1e-10]], inequalityValues: [0], differenced: { inequalities: 1, equalities: 0 } }));
    assert.deepEqual(small.inequalities, [true]);
  });
});

describe("the rank decision keeps a row whose value says something", () => {
  it("keeps a twin whose value disagrees: a contradicting equality, a tighter inequality", () => {
    const contradicting = keptRows(
      rows({
        equalityGradients: [
          [1, 1],
          [1 + NOISE, 1],
        ],
        equalityValues: [0, 1],
        differenced: { inequalities: 0, equalities: 1 },
      }),
    );
    assert.deepEqual(contradicting.equalities, [true, true]);
    const tighter = keptRows(
      rows({
        equalityGradients: [[1, 1]],
        equalityValues: [0],
        inequalityGradients: [[1 + NOISE, 1]],
        inequalityValues: [1],
        differenced: { inequalities: 1, equalities: 0 },
      }),
    );
    assert.deepEqual(tighter.inequalities, [true]);
  });

  it("keeps what an inequality cannot imply: its opposite, an equality beside it, or a box side x is clear of", () => {
    const opposite = keptRows(
      rows({
        inequalityGradients: [
          [1, 1],
          [-1 - NOISE, -1],
        ],
        inequalityValues: [0, 0],
        differenced: { inequalities: 1, equalities: 0 },
      }),
    );
    assert.deepEqual(opposite.inequalities, [true, true]);
    const equality = keptRows(
      rows({
        inequalityGradients: [[1, 1]],
        inequalityValues: [0],
        equalityGradients: [[1 + NOISE, 1]],
        equalityValues: [0],
        differenced: { inequalities: 0, equalities: 1 },
      }),
    );
    assert.deepEqual(equality.equalities, [true]);
    const clear = keptRows(
      rows({
        box: [{ lower: -1, upper: Infinity }, FREE],
        inequalityGradients: [[-1, NOISE]],
        inequalityValues: [-1],
        differenced: { inequalities: 1, equalities: 0 },
      }),
    );
    assert.deepEqual(clear.inequalities, [true]);
  });
});

describe("the rank decision on abnormal rows", () => {
  it("keeps a row that is not finite, and answers nothing for no rows", () => {
    const notFinite = keptRows(rows({ inequalityGradients: [[Number.NaN, 1]], inequalityValues: [0], differenced: { inequalities: 1, equalities: 0 } }));
    assert.deepEqual(notFinite.inequalities, [true]);
    assert.deepEqual(keptRows(rows({})), { inequalities: [], equalities: [] });
  });
});

describe("the subproblem over the rows the rank decision keeps", () => {
  it("steps along an equality that a differenced inequality twins, giving the left-out row multiplier 0", () => {
    const input = {
      curvature: identityFactor(2),
      gradient: [2, 0],
      box: [FREE, FREE],
      equalityGradients: [[1, 1]],
      equalityValues: [0],
      inequalityGradients: [[-1 - NOISE, -1 + NOISE]],
      inequalityValues: [0],
      valueTolerance: VALUE_TOLERANCE,
    };
    const step = subproblemStep({ ...input, differenced: ONE_DIFFERENCED_INEQUALITY, slopeAlong: () => 0 });
    assert.ok(!isSpreadsheetErrorValue(step));
    assert.ok(Math.abs((step.d[0] ?? Number.NaN) + 1) < 1e-12 && Math.abs((step.d[1] ?? Number.NaN) - 1) < 1e-12, String(step.d));
    assert.deepEqual(step.inequalityMultipliers, [0]);
    const exact = subproblemStep(input);
    assert.ok(!isSpreadsheetErrorValue(exact) && Math.abs(exact.d[0] ?? Number.NaN) < 1e-6, String(isSpreadsheetErrorValue(exact) ? exact : exact.d));
  });
});

describe("the rank decision confirms a suspect row by g's measured slope", () => {
  const besideEquality = (slopeAlong: RankRows["slopeAlong"]): boolean[] =>
    keptRows(
      rows({
        equalityGradients: [[1, 0]],
        equalityValues: [0],
        inequalityGradients: [[1, 2 ** -24]],
        inequalityValues: [0],
        differenced: ONE_DIFFERENCED_INEQUALITY,
        slopeAlong,
      }),
    ).inequalities;

  it("keeps a row whose slope along the direction it adds is its own, however small beside its length", () => {
    assert.deepEqual(
      besideEquality(() => 2 ** -24),
      [true],
    );
    assert.deepEqual(
      besideEquality(() => 0),
      [false],
    );
  });

  it("keeps a suspect row where the slope cannot be measured, or nothing measures it", () => {
    assert.deepEqual(
      besideEquality(() => undefined),
      [true],
    );
    assert.deepEqual(besideEquality(undefined), [true]);
  });

  it("measures along the direction the row adds, a unit vector over every coordinate", () => {
    const directions: number[][] = [];
    keptRows(
      rows({
        box: [FREE, FREE, { lower: 0, upper: 0 }],
        equalityGradients: [[1, 0, 5]],
        equalityValues: [0],
        inequalityGradients: [[1, 2 ** -24, 0]],
        inequalityValues: [0],
        differenced: ONE_DIFFERENCED_INEQUALITY,
        slopeAlong: (_, direction) => {
          directions.push(direction);
          return 0;
        },
      }),
    );
    assert.deepEqual(directions, [[0, 1, 0]]);
  });
});

describe("the rank decision measures a small gradient and reads exact inequalities as rays", () => {
  it("leaves out a gradient small beside its value only where g's slope along it is small too", () => {
    const nearlyFlat = (slope: number): boolean[] =>
      keptRows(rows({ size: 1, inequalityGradients: [[1e-6]], inequalityValues: [1], differenced: ONE_DIFFERENCED_INEQUALITY, slopeAlong: () => slope }))
        .inequalities;
    assert.deepEqual(nearlyFlat(1e-9), [false]);
    assert.deepEqual(nearlyFlat(1e-6), [true]);
  });

  it("reads opposite exact inequalities as the equality they make, in either order", () => {
    const pair = [
      [1, 1],
      [-1, -1],
    ];
    [pair, [...pair].reverse()].forEach((exact) => {
      const kept = keptRows(rows({ inequalityGradients: [...exact, [-1 - NOISE, -1]], inequalityValues: [0, 0, 0], differenced: ONE_DIFFERENCED_INEQUALITY }));
      assert.deepEqual(kept.inequalities, [true, true, false]);
    });
  });
});
