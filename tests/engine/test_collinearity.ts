// When LINEST, LOGEST, TREND and GROWTH keep an x column: judged by its spread, not its size,
// above what rounding of its values could leave, and never past as many columns as rows.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { addsToFit, COLLINEAR_TOLERANCE, ROUNDING_ALLOWANCE } from "../../src/engine/functions/collinearity.ts";

const OFFSET = 1e12;
const SPREAD_OF_ONE_TO_FIVE = Math.sqrt(10);
const WHOLE_NEAR_OFFSET = OFFSET * Math.sqrt(5);
const ROWS = 5;

describe("a column that adds to the fit", () => {
  it("keeps 1E12 + 1 … 5: what is left after the constant is its whole spread", () => {
    const sizes = { left: SPREAD_OF_ONE_TO_FIVE, spread: SPREAD_OF_ONE_TO_FIVE, whole: WHOLE_NEAR_OFFSET };
    assert.equal(addsToFit(sizes, ROWS, 1), true);
  });

  it("keeps a column near 0 whose part left is well above the tolerance", () => {
    assert.equal(addsToFit({ left: 1, spread: 3, whole: 3 }, ROWS, 2), true);
  });

  it("keeps the constant itself, whose spread is 0", () => {
    assert.equal(addsToFit({ left: Math.sqrt(ROWS), spread: 0, whole: Math.sqrt(ROWS) }, ROWS, 0), true);
  });
});

describe("a column collinear with those before it", () => {
  it("leaves out a column with nothing left", () => {
    assert.equal(addsToFit({ left: 0, spread: 3, whole: 3 }, ROWS, 1), false);
  });

  it("leaves out a column whose part left is below the tolerance of its spread", () => {
    const spread = 2;
    assert.equal(addsToFit({ left: (COLLINEAR_TOLERANCE * spread) / 2, spread, whole: spread }, ROWS, 1), false);
  });

  it("leaves out a part left that rounding of values near 1E12 could explain, though its spread is as small", () => {
    const floor = ROUNDING_ALLOWANCE * ROWS * Number.EPSILON * WHOLE_NEAR_OFFSET;
    assert.equal(addsToFit({ left: floor / 2, spread: floor / 2, whole: WHOLE_NEAR_OFFSET }, ROWS, 1), false);
  });

  it("leaves out every column once as many are kept as there are rows", () => {
    assert.equal(addsToFit({ left: 1, spread: 1, whole: 1 }, ROWS, ROWS), false);
  });
});

describe("sizes that are not finite", () => {
  it("leaves out a column whose part left is NaN or whose size is infinite", () => {
    assert.equal(addsToFit({ left: Number.NaN, spread: 1, whole: 1 }, ROWS, 1), false);
    assert.equal(addsToFit({ left: 1, spread: 1, whole: Number.POSITIVE_INFINITY }, ROWS, 1), false);
  });
});
