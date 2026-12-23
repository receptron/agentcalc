import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isLeastSquaresSingular, type LeastSquaresInput } from "../../src/engine/functions/slsqp-least-squares-math.ts";
import type { VariableBound } from "../../src/engine/functions/linear-program-math.ts";

const FREE: VariableBound = { lower: -Infinity, upper: Infinity };
const FIXED: VariableBound = { lower: 0, upper: 0 };

/** A diagonal curvature D, L the identity, with the rows and box given. */
function diagonal(pivots: number[], rows: Partial<Omit<LeastSquaresInput, "curvature">> = {}): LeastSquaresInput {
  return {
    curvature: { lower: pivots.map((_, i) => pivots.map((__, j) => (i === j ? 1 : 0))), diagonal: pivots },
    equalityGradients: rows.equalityGradients ?? [],
    inequalityGradients: rows.inequalityGradients ?? [],
    box: rows.box ?? pivots.map(() => FREE),
  };
}

describe("isLeastSquaresSingular without inequalities: DGELSY's rank at √ε (status 7)", () => {
  it("passes a factor whose condition clears √ε, and rejects one short of it", () => {
    assert.equal(isLeastSquaresSingular(diagonal([1, 1])), false);
    assert.equal(isLeastSquaresSingular(diagonal([1, 2 ** -50])), false);
    assert.equal(isLeastSquaresSingular(diagonal([1, 2 ** -54])), true);
  });

  it("is relative: one free column passes at any positive size, and not at zero", () => {
    assert.equal(isLeastSquaresSingular(diagonal([2 ** -200])), false);
    assert.equal(isLeastSquaresSingular(diagonal([0])), true);
  });

  it("reads the off-diagonal factor: E = D^½·Lᵀ", () => {
    const coupled: LeastSquaresInput = {
      ...diagonal([1, 1]),
      curvature: {
        lower: [
          [1, 0],
          [2 ** 40, 1],
        ],
        diagonal: [1, 1],
      },
    };
    assert.equal(isLeastSquaresSingular(coupled), true);
  });
});

describe("isLeastSquaresSingular with inequalities: lsi's |Rⱼⱼ| ≥ ε (status 5)", () => {
  it("is absolute: a factor far from ε passes, one below ε does not, whatever its condition", () => {
    const row = { inequalityGradients: [[1, 0]] };
    assert.equal(isLeastSquaresSingular(diagonal([1, 2 ** -60], row)), false);
    assert.equal(isLeastSquaresSingular(diagonal([1, 2 ** -80], row)), false);
    assert.equal(isLeastSquaresSingular(diagonal([2 ** -110, 2 ** -110], row)), true);
  });

  it("resolves doubt toward singular, within the rounding of ‖E‖", () => {
    assert.equal(isLeastSquaresSingular(diagonal([1, 2 ** -100], { inequalityGradients: [[1, 0]] })), true);
  });

  it("counts a finite side of a free coordinate as an inequality, as scipy's bounds are rows", () => {
    assert.equal(isLeastSquaresSingular(diagonal([1, 2 ** -60])), true);
    assert.equal(isLeastSquaresSingular(diagonal([1, 2 ** -60], { box: [{ lower: -1, upper: Infinity }, FREE] })), false);
  });
});

describe("isLeastSquaresSingular over the free coordinates and the equalities' directions", () => {
  it("drops a fixed coordinate, its side no inequality", () => {
    assert.equal(isLeastSquaresSingular(diagonal([1, 2 ** -60], { box: [FREE, FIXED] })), false);
  });

  it("measures the same directions for an equality near the largest double as for it halved", () => {
    assert.equal(isLeastSquaresSingular(diagonal([2 ** 54, 1, 1], { equalityGradients: [[2 ** 1023, 1, 0]] })), false);
    assert.equal(isLeastSquaresSingular(diagonal([2 ** 54, 1, 1], { equalityGradients: [[2 ** 1022, 0.5, 0]] })), false);
  });

  it("tests only the directions the equalities leave", () => {
    assert.equal(isLeastSquaresSingular(diagonal([1, 1, 2 ** -60], { equalityGradients: [[0, 0, 1]] })), false);
    assert.equal(isLeastSquaresSingular(diagonal([1, 1, 2 ** -60], { equalityGradients: [[1, 0, 0]] })), true);
    assert.equal(isLeastSquaresSingular(diagonal([1, 2 ** -60], { equalityGradients: [[1, 0]] })), false);
  });

  it("allows for the directions moving with the equalities' condition, measured with each row at unit length", () => {
    const pivots = [1, 1, 1, 2 ** -60];
    assert.equal(
      isLeastSquaresSingular(
        diagonal(pivots, {
          equalityGradients: [
            [0, 0, 1, 0],
            [0, 0, 0, 2 ** -40],
          ],
        }),
      ),
      false,
    );
    assert.equal(
      isLeastSquaresSingular(
        diagonal(pivots, {
          equalityGradients: [
            [0, 0, 1, 1],
            [0, 0, 1, 1 + 2 ** -44],
          ],
        }),
      ),
      true,
    );
  });

  it("is no test where nothing is free or the equalities leave no direction", () => {
    assert.equal(isLeastSquaresSingular(diagonal([0], { equalityGradients: [[1]] })), false);
    assert.equal(isLeastSquaresSingular(diagonal([0, 0], { box: [FIXED, FIXED] })), false);
  });

  it("measures a factor of 400 free coordinates without spreading its entries into one call", () => {
    assert.equal(
      isLeastSquaresSingular(
        diagonal(
          Array.from({ length: 400 }, () => 1),
          { inequalityGradients: [Array.from({ length: 400 }, () => 0)] },
        ),
      ),
      false,
    );
  });

  it("is singular for a negative or unmeasurable pivot", () => {
    assert.equal(isLeastSquaresSingular(diagonal([1, -1])), true);
    assert.equal(isLeastSquaresSingular(diagonal([1, Number.NaN])), true);
  });
});
