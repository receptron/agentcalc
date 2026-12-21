// The SLSQP subproblem's flat-row rule (slsqp-flat-rows-math.ts): which differenced rows it leaves out, both ways.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { identityFactor } from "../../src/engine/functions/ldl-factor-math.ts";
import type { VariableBound } from "../../src/engine/functions/linear-program-math.ts";
import { keptRows, type LinearisedRows } from "../../src/engine/functions/slsqp-flat-rows-math.ts";
import { subproblemStep } from "../../src/engine/functions/slsqp-subproblem-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";

// A forward difference's error on a row of length about 1.
const NOISE = 1e-9;
const FREE: VariableBound = { lower: -Infinity, upper: Infinity };
const ONE_DIFFERENCED_INEQUALITY = { inequalities: 1, equalities: 0 };
const ONE_DIFFERENCED_EQUALITY = { inequalities: 0, equalities: 1 };
// The rounding of the values a slope is measured from, for a row of value about 1.
const ROUNDING = 1e-10;
const FLAT = { slope: 0, rounding: ROUNDING };

/** Rows with `differenced` trailing ones of each kind, over a free box of `size` unless given; g measures flat along
 *  every direction unless `slopeAlong` says otherwise. */
const rows = (partial: Partial<LinearisedRows> & { size?: number }): LinearisedRows => ({
  inequalityGradients: [],
  inequalityValues: [],
  equalityGradients: [],
  equalityValues: [],
  differenced: { inequalities: 0, equalities: 0 },
  box: Array.from({ length: partial.size ?? 2 }, () => FREE),
  slopeAlong: () => FLAT,
  ...partial,
});

/** One differenced inequality with this gradient and value, over a free box, measured as `slope` with `rounding`. */
const lone = (gradient: number[], value: number, slope?: number, rounding = ROUNDING): boolean[] =>
  keptRows(
    rows({
      size: gradient.length,
      inequalityGradients: [gradient],
      inequalityValues: [value],
      differenced: ONE_DIFFERENCED_INEQUALITY,
      slopeAlong: () => (slope === undefined ? undefined : { slope, rounding }),
    }),
  ).inequalities;

describe("the flat-row rule leaves out a differenced row with no slope a measurement can detect", () => {
  it("leaves out a gradient that is rounding beside its value, as a one-sided difference of a zero slope at a bound", () => {
    const kept = keptRows(
      rows({ size: 1, box: [{ lower: 0, upper: 2 }], inequalityGradients: [[-1e-16]], inequalityValues: [1], differenced: ONE_DIFFERENCED_INEQUALITY }),
    );
    assert.deepEqual(kept.inequalities, [false]);
  });

  it("leaves out an exactly zero gradient without measuring, and a differenced equality as an inequality", () => {
    assert.deepEqual(lone([0, 0], 1, undefined), [false]);
    const kept = keptRows(rows({ equalityGradients: [[1e-12, 0]], equalityValues: [-1], differenced: ONE_DIFFERENCED_EQUALITY }));
    assert.deepEqual(kept.equalities, [false]);
  });

  it("reads only the coordinates d can move: a slope where the box fixes x is no step's", () => {
    const kept = keptRows(
      rows({ box: [{ lower: 0, upper: 0 }, FREE], inequalityGradients: [[5, 1e-12]], inequalityValues: [1], differenced: ONE_DIFFERENCED_INEQUALITY }),
    );
    assert.deepEqual(kept.inequalities, [false]);
  });

  it("measures along the free gradient, a unit vector over every coordinate", () => {
    const directions: number[][] = [];
    keptRows(
      rows({
        box: [FREE, { lower: 0, upper: 0 }, FREE],
        inequalityGradients: [[3e-6, 5, -4e-6]],
        inequalityValues: [1],
        differenced: ONE_DIFFERENCED_INEQUALITY,
        slopeAlong: (_, direction) => {
          directions.push(direction);
          return FLAT;
        },
      }),
    );
    assert.equal(directions.length, 1);
    [0.6, 0, -0.8].forEach((expected, at) => assert.ok(Math.abs((directions[0]?.[at] ?? Number.NaN) - expected) < 1e-15, String(directions[0])));
  });
});

describe("the flat-row rule keeps every other row", () => {
  it("keeps exact rows, a zero gradient among them, and every row when none is differenced", () => {
    const kept = keptRows(rows({ inequalityGradients: [[0, 0]], inequalityValues: [1], equalityGradients: [[0, 0]], equalityValues: [1] }));
    assert.deepEqual(kept, { inequalities: [true], equalities: [true] });
  });

  it("keeps a twin of another row, which is the subproblem's to judge", () => {
    const kept = keptRows(
      rows({
        equalityGradients: [[1, 1]],
        equalityValues: [0],
        inequalityGradients: [[-1 - NOISE, -1]],
        inequalityValues: [0],
        differenced: ONE_DIFFERENCED_INEQUALITY,
      }),
    );
    assert.deepEqual(kept, { inequalities: [true], equalities: [true] });
  });

  it("keeps a small gradient that is not small beside its value, a zero value included", () => {
    assert.deepEqual(lone([2 ** -30, 0], 0), [true]);
    assert.deepEqual(lone([1e-3, 0], 1), [true]);
  });

  it("keeps a small gradient whose measured slope is its own, or cannot be measured", () => {
    assert.deepEqual(lone([1e-6], 1, 1e-6), [true]);
    assert.deepEqual(lone([-1], 2 ** 24, -1, 6e-4), [true]);
    assert.deepEqual(lone([1e-180], 0), [true]);
    assert.deepEqual(lone([1e-6], 1, undefined), [true]);
    assert.deepEqual(
      keptRows(rows({ size: 1, inequalityGradients: [[1e-6]], inequalityValues: [1], differenced: ONE_DIFFERENCED_INEQUALITY, slopeAlong: undefined }))
        .inequalities,
      [true],
    );
    assert.deepEqual(lone([1e-6], 1, 1e-9), [true]);
    assert.deepEqual(lone([1e-6], 1, 3e-10), [false]);
  });

  it("keeps a row that is not finite, and answers nothing for no rows", () => {
    assert.deepEqual(lone([Number.NaN, 0], 1), [true]);
    assert.deepEqual(lone([0, 0], Number.NaN), [true]);
    assert.deepEqual(keptRows(rows({})), { inequalities: [], equalities: [] });
  });
});

describe("the subproblem over the rows the flat-row rule keeps", () => {
  it("steps past a flat differenced row it leaves out, giving that row multiplier 0", () => {
    const input = {
      curvature: identityFactor(1),
      gradient: [-2],
      box: [{ lower: 0, upper: 2 }],
      equalityGradients: [],
      equalityValues: [],
      inequalityGradients: [[-1e-16]],
      inequalityValues: [1],
    };
    const step = subproblemStep({ ...input, differenced: ONE_DIFFERENCED_INEQUALITY, slopeAlong: () => FLAT });
    assert.ok(!isSpreadsheetErrorValue(step));
    assert.ok(Math.abs((step.d[0] ?? Number.NaN) - 2) < 1e-12, String(step.d));
    assert.deepEqual(step.inequalityMultipliers, [0]);
    assert.deepEqual(step.kept?.inequalities, [false]);
  });
});
