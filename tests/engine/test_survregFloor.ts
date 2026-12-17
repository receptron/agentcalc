// The rounding floor against rounding the fitted line carries from the rows it was fitted on to any row.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { ALONE } from "./survregAnswers.ts";
import { gramInverseOf, propagatedRounding } from "../../src/engine/functions/survreg-floor.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";

const DISTRIBUTIONS = ["weibull", "lognormal", "loglogistic"];
// Every subject on log T = x₁·log 2 with one censored subject: the likelihood grows without bound as σ → 0. The first
// pair has that subject far along x₂; the second has x₂ ≈ 100·x₁, nearly collinear. Each in both row orders.
const EXACT_LINES = [
  "{1;2;4;8;1},{1;1;1;1;0},{0,0;1,0;2,0;3,1;0,100}",
  "{2;1;4;8;1},{1;1;1;1;0},{1,0;0,0;2,0;3,1;0,100}",
  "{1;2;4;8;1},{1;1;1;1;0},{0,0;1,100;2,200;3,301;0,100}",
  "{2;1;4;8;1},{1;1;1;1;0},{1,100;0,0;2,200;3,301;0,100}",
];

const inverseOf = (columns: number[][], kept: boolean[]) => {
  const found = gramInverseOf(columns, kept);
  assert.ok(!isSpreadsheetErrorValue(found));
  return found;
};

describe("the floor takes the rounding the line carries from its fitted rows", () => {
  it("answers #NUM! for an exact line in either row order, for every law", () => {
    DISTRIBUTIONS.forEach((distribution) =>
      EXACT_LINES.forEach((arrays) =>
        assert.deepEqual(spilledBeside(`=SURVREG(${arrays},"${distribution}")`, ALONE), [["#NUM!"]], `${distribution} ${arrays}`),
      ),
    );
  });

  it("carries each fitted row's rounding to a row far along the column, scaled by its lever", () => {
    // Rows at x = −1 and 1 fit the line through both (h = 1 on itself, 0 across); x = 9 sees them at h = (1 + 9·x_k)/2.
    const columns = [[-1, 1, 9]];
    const basis = [true, true, false];
    const inverse = inverseOf(columns, basis);
    assert.deepEqual(propagatedRounding(columns, [1, 2, 1000], basis, inverse), [1, 2, 4 * 1 + 5 * 2]);
    const later = [[9, -1, 1]];
    const laterBasis = [false, true, true];
    assert.deepEqual(propagatedRounding(later, [1000, 1, 2], laterBasis, inverseOf(later, laterBasis)), [4 * 1 + 5 * 2, 1, 2], "fitted rows after the far one");
  });

  it("leaves a fitted row its own share where the rows do not mix, and nothing where they carry no rounding", () => {
    const columns = [[-1, -1, 1, 1]];
    const basis = [true, true, true, true];
    const inverse = inverseOf(columns, basis);
    assert.deepEqual(propagatedRounding(columns, [2, 2, 4, 4], basis, inverse), [2, 2, 4, 4]);
    assert.deepEqual(propagatedRounding(columns, [0, 0, 0, 0], basis, inverse), [0, 0, 0, 0]);
  });

  it("is #NUM! for collinear fitted rows", () => {
    assert.ok(isSpreadsheetErrorValue(gramInverseOf([[1, 1, 1]], [true, true, true])));
  });
});
