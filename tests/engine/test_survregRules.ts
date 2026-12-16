// SURVREG's two rules at the edges of the doubles, as pure functions: where a censored subject far out in covariates
// is held to start, and when a residual departs from the line beyond its rounding.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { leastHolding } from "../../src/engine/functions/survreg-start.ts";
import { residualStandardOf } from "../../src/engine/functions/survreg-scaling.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";

const SOLVE_TOLERANCE = 1e-9;

describe("leastHolding", () => {
  const near = (actual: readonly number[] | null, expected: readonly number[]): void => {
    assert.ok(actual, "held");
    expected.forEach((value, j) => assert.ok(Math.abs((actual[j] ?? Number.NaN) - value) < SOLVE_TOLERANCE, `${actual} vs ${expected}`));
  };

  it("is the least b on a single row's half-space", () => near(leastHolding([{ x: [3, 4], target: 25 }], 2), [3, 4]));

  it("is 0 where 0 already holds every row", () => near(leastHolding([{ x: [1, 0], target: -1 }], 2), [0, 0]));

  it("holds the stricter of two parallel rows of different lengths", () => {
    near(
      leastHolding(
        [
          { x: [100, 100], target: 10 },
          { x: [1, 1], target: 10 },
        ],
        2,
      ),
      [5, 5],
    );
  });

  it("holds a row repeated many times once", () => {
    const COPIES = 512;
    near(
      leastHolding(
        Array.from({ length: COPIES }, () => ({ x: [1, 1], target: 2 })),
        2,
      ),
      [1, 1],
    );
  });

  it("is null where no row is given or the rows oppose", () => {
    assert.equal(leastHolding([], 2), null);
    assert.equal(
      leastHolding(
        [
          { x: [1, 0], target: 1 },
          { x: [-1, 0], target: 1 },
        ],
        2,
      ),
      null,
    );
  });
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

  it("ignores a subject censored below an exact event line", () => {
    const events = [true, true, true, false];
    const standard = residualStandardOf([0, 0, 0, -1], events, { magnitudes: ones(4), basis: events });
    assert.ok(isSpreadsheetErrorValue(standard));
  });
});
