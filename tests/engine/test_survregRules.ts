// SURVREG's two rules at the edges of the doubles, as pure functions: where a censored subject far out in covariates
// is held to start, and when a residual departs from the line beyond its rounding.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { heldLevel, nearestHolding } from "../../src/engine/functions/survreg-start.ts";
import { residualStandardOf, unitInLastPlace } from "../../src/engine/functions/survreg-scaling.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";

const SOLVE_TOLERANCE = 1e-9;

// The level is searched to its order of magnitude only.
const LEVEL_TOLERANCE = 1e-6;
const weibullCurvature = (u: number): number => Math.exp(u);

describe("heldLevel", () => {
  it("is −log w for the Weibull's curvature e^u", () => {
    [2, 1e9, 1e20, 1e300].forEach((weight) => assert.ok(Math.abs(heldLevel(weibullCurvature, weight) + Math.log(weight)) < LEVEL_TOLERANCE, `${weight}`));
  });

  it("is where a bounded curvature falls to one over the weight", () => {
    const logistic = (u: number): number => 1 / (1 + Math.exp(-u)) / (1 + Math.exp(u));
    const weight = 1e12;
    const level = heldLevel(logistic, weight);
    assert.ok(Math.abs(Math.log(weight * logistic(level))) < LEVEL_TOLERANCE, `${level}`);
  });

  it("is 0 where the curvature is already at most one", () => {
    [1, 0.5, Number.NaN].forEach((weight) => assert.equal(heldLevel(weibullCurvature, weight), 0, `${weight}`));
    assert.equal(
      heldLevel(() => 0, 1e9),
      0,
    );
  });

  it("stays finite and below the line where the weight overflows", () => {
    const level = heldLevel(weibullCurvature, Number.POSITIVE_INFINITY);
    assert.ok(Number.isFinite(level) && level < 0, `${level}`);
  });
});

describe("nearestHolding", () => {
  const near = (actual: readonly number[] | null, expected: readonly number[]): void => {
    assert.ok(actual, "held");
    expected.forEach((value, j) => assert.ok(Math.abs((actual[j] ?? Number.NaN) - value) < SOLVE_TOLERANCE, `${actual} vs ${expected}`));
  };

  it("is the least b on a single row's half-space", () => near(nearestHolding([{ x: [3, 4], target: 25 }], [0, 0]), [3, 4]));

  it("keeps a start that already holds every row", () => near(nearestHolding([{ x: [1, 0], target: 1 }], [2, 5]), [2, 5]));

  it("moves a start least onto a row's half-space", () => near(nearestHolding([{ x: [1, 0], target: 3 }], [2, 5]), [3, 5]));

  it("holds the stricter of two parallel rows of different lengths", () => {
    near(
      nearestHolding(
        [
          { x: [100, 100], target: 10 },
          { x: [1, 1], target: 10 },
        ],
        [0, 0],
      ),
      [5, 5],
    );
  });

  it("holds a row repeated many times once", () => {
    const COPIES = 512;
    near(
      nearestHolding(
        Array.from({ length: COPIES }, () => ({ x: [1, 1], target: 2 })),
        [0, 0],
      ),
      [1, 1],
    );
  });

  it("keeps the start where no row is given, and is null where the rows oppose", () => {
    assert.deepEqual(nearestHolding([], [1, 2]), [1, 2]);
    assert.equal(
      nearestHolding(
        [
          { x: [1, 0], target: 1 },
          { x: [-1, 0], target: 1 },
        ],
        [0, 0],
      ),
      null,
    );
  });
});

describe("unitInLastPlace", () => {
  it("is the gap to the next double up, across a binade", () => {
    assert.equal(unitInLastPlace(1), Number.EPSILON);
    assert.equal(unitInLastPlace(Math.log(7)), Number.EPSILON);
    assert.equal(unitInLastPlace(2 - Number.EPSILON), Number.EPSILON);
    assert.equal(unitInLastPlace(2), 2 * Number.EPSILON);
    assert.equal(unitInLastPlace(0.75), Number.EPSILON / 2);
    assert.equal(unitInLastPlace(Number.MAX_SAFE_INTEGER), 1);
  });

  it("is 0 for 0", () => assert.equal(unitInLastPlace(0), 0));
});

describe("residualStandardOf", () => {
  const all = (n: number): boolean[] => Array.from({ length: n }, () => true);
  const ones = (n: number): number[] => Array.from({ length: n }, () => 1);

  it("refuses residuals that are all rounding", () => {
    const standard = residualStandardOf([0, Number.EPSILON, -Number.EPSILON], all(3), { magnitudes: ones(3), basis: all(3) });
    assert.ok(isSpreadsheetErrorValue(standard));
  });

  it("scales by residuals beyond their rounding", () => {
    const standard = residualStandardOf([-1, 0, 1], all(3), { magnitudes: ones(3), basis: all(3) });
    assert.ok(!isSpreadsheetErrorValue(standard) && standard.spread > 0);
  });

  it("reads a departure within the rounding of a row's own large terms as rounding, on or off the line's rows", () => {
    assert.ok(isSpreadsheetErrorValue(residualStandardOf([0, 0, 1e-6], all(3), { magnitudes: [1, 1, 1e12], basis: all(3) })));
    const events = [true, true, true, false];
    assert.ok(isSpreadsheetErrorValue(residualStandardOf([0, 0, 0, 1e-6], events, { magnitudes: [1, 1, 1, 1e12], basis: events })));
  });

  it("does not let a censored row's large terms, outside the line's rows, hide another row's departure", () => {
    const events = [true, true, true, true, false, false];
    const standard = residualStandardOf([0, 0, 0, 0, 1e-5, 0], events, { magnitudes: [1, 1, 1, 1, 1, 1e11], basis: events });
    assert.ok(!isSpreadsheetErrorValue(standard));
  });

  it("lets the line's own large terms set every row's floor", () => {
    const events = [true, true, true, false];
    const standard = residualStandardOf([0, 0, 0, 1e-6], events, { magnitudes: [1e12, 1, 1, 1], basis: events });
    assert.ok(isSpreadsheetErrorValue(standard));
  });

  it("takes the line's own rows' terms and centre whichever rows are tested, censored rows of an all-subject line included", () => {
    const events = [true, true, false, false];
    const standard = residualStandardOf([1e-14, -1e-14, 0, 0], events, { magnitudes: [1, 1, 100, 100], basis: [true, true, true, true] });
    assert.ok(isSpreadsheetErrorValue(standard));
  });

  it("ignores a subject censored below an exact event line", () => {
    const events = [true, true, true, false];
    const standard = residualStandardOf([0, 0, 0, -1], events, { magnitudes: ones(4), basis: events });
    assert.ok(isSpreadsheetErrorValue(standard));
  });
});
