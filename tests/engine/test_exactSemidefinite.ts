/** Exact determinants and exact positive semidefiniteness, both ways, and the rescaled Q that rounding left indefinite. */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { rationalOf, type Rational } from "./exactRational.ts";
import { exactDeterminant, isPositiveSemidefinite } from "./exactSemidefinite.ts";

const exact = (rows: number[][]): Rational[][] => rows.map((row) => row.map(rationalOf));
const fraction = (numerator: bigint, denominator = 1n): Rational => ({ numerator, denominator });

describe("the exact determinant", () => {
  it("of the empty matrix, a diagonal and a fraction", () => {
    assert.deepEqual(exactDeterminant([]), fraction(1n));
    assert.deepEqual(
      exactDeterminant(
        exact([
          [2, 0],
          [0, 3],
        ]),
      ),
      fraction(6n),
    );
    assert.deepEqual(
      exactDeterminant(
        exact([
          [0.5, 1],
          [1, 3],
        ]),
      ),
      fraction(1n, 2n),
    );
  });
});

describe("the exact determinant with the pivot below the top", () => {
  it("with the pivot below the top, its sign flipped once per row passed", () => {
    assert.deepEqual(
      exactDeterminant(
        exact([
          [0, 1],
          [1, 0],
        ]),
      ),
      fraction(-1n),
    );
    assert.deepEqual(
      exactDeterminant(
        exact([
          [0, 1, 0],
          [0, 0, 1],
          [1, 0, 0],
        ]),
      ),
      fraction(1n),
    );
  });

  it("of a singular matrix and one whose first column is zero", () => {
    assert.deepEqual(
      exactDeterminant(
        exact([
          [1, 1],
          [1, 1],
        ]),
      ),
      fraction(0n),
    );
    assert.deepEqual(
      exactDeterminant(
        exact([
          [0, 1],
          [0, 2],
        ]),
      ),
      fraction(0n),
    );
  });
});

describe("exact positive semidefiniteness", () => {
  it("holds for definite, singular and empty matrices", () => {
    assert.equal(isPositiveSemidefinite([]), true);
    assert.equal(
      isPositiveSemidefinite([
        [2, 1],
        [1, 2],
      ]),
      true,
    );
    assert.equal(
      isPositiveSemidefinite([
        [1, 1],
        [1, 1],
      ]),
      true,
    );
    assert.equal(
      isPositiveSemidefinite([
        [0, 0],
        [0, 0],
      ]),
      true,
    );
  });
});

describe("exact positive semidefiniteness fails", () => {
  it("fails for a negative diagonal or a negative determinant", () => {
    assert.equal(isPositiveSemidefinite([[-1]]), false);
    assert.equal(
      isPositiveSemidefinite([
        [1, 2],
        [2, 1],
      ]),
      false,
    );
  });

  it("fails where the leading minors are all zero but another principal minor is negative", () => {
    assert.equal(
      isPositiveSemidefinite([
        [0, 0, 0],
        [0, 0, 1],
        [0, 1, 0],
      ]),
      false,
    );
    assert.equal(
      isPositiveSemidefinite([
        [0, 0],
        [0, -1],
      ]),
      false,
    );
  });

  it("fails for Q = [[1, 1], [1, 1]] rescaled by 0.01 and scales [1, 10] in doubles, as 0.1² > 0.01 exactly (Codex round 6)", () => {
    const scales = [1, 10];
    const rescaled = [
      [1, 1],
      [1, 1],
    ].map((row, j) => row.map((value, k) => 0.01 * ((scales[j] ?? 1) * (scales[k] ?? 1)) * value));
    assert.deepEqual(rescaled, [
      [0.01, 0.1],
      [0.1, 1],
    ]);
    assert.equal(isPositiveSemidefinite(rescaled), false);
  });
});
