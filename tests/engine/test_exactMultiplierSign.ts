import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { determinant, determinantSign, exactMultipliers, exactMultiplierSign, residualSign } from "../../src/engine/functions/exact-multiplier-sign-math.ts";

const IDENTITY_3 = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];
const ZERO_3 = IDENTITY_3.map((row) => row.map(() => 0));

describe("determinantSign", () => {
  it("reads the sign of whole-number determinants, row swaps included", () => {
    assert.equal(determinantSign([[2n]]), 1);
    assert.equal(determinantSign([[-3n]]), -1);
    assert.equal(
      determinantSign([
        [0n, 1n],
        [1n, 0n],
      ]),
      -1,
    );
    assert.equal(
      determinantSign([
        [2n, 1n, 0n],
        [1n, 3n, 1n],
        [0n, 1n, 4n],
      ]),
      1,
    );
  });

  it("is 0 for a singular matrix, and 1 for an empty one", () => {
    assert.equal(
      determinantSign([
        [1n, 2n],
        [2n, 4n],
      ]),
      0,
    );
    assert.equal(determinantSign([]), 1);
  });

  it("is exact where the doubles would round the determinant to 0", () => {
    const big = 2n ** 60n;
    assert.equal(
      determinantSign([
        [big + 1n, big],
        [big, big - 1n],
      ]),
      -1,
    );
  });
});

describe("exactMultiplierSign", () => {
  it("is exactly 0 for #305's multiplier that a solve rounds to a tiny negative", () => {
    const normals = [
      [-0.25, 0.75, 1],
      [0, 1, 0],
      [0, 0, -1],
    ];
    const q = [
      [25, 14, 28],
      [14, 8, 16],
      [28, 16, 32],
    ];
    assert.equal(exactMultiplierSign(normals, q, [0, -5, 0], [0, 0, 0], 2), 0);
    assert.equal(exactMultiplierSign(normals, q, [0, -5, 0], [0, 0, 0], 1), 1);
    assert.equal(exactMultiplierSign(normals, q, [0, -5, 0], [0, 0, 0], 0), 0);
  });

  it("is −1 for a multiplier that is negative however small", () => {
    // −x ≤ 0 at x = 0 with c = (−2⁻¹⁰⁰⁰, 0, 0): the multiplier is −2⁻¹⁰⁰⁰.
    assert.equal(
      exactMultiplierSign(
        [
          [-1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
        ],
        ZERO_3,
        [-(2 ** -1000), 0, 0],
        [0, 0, 0],
        0,
      ),
      -1,
    );
  });

  it("carries Q·x exactly beside a large c", () => {
    // x₁ ≤ 1 held at x = (1, 0, 0) with Q = I and c₁ = −1 − 2⁻⁵²: the multiplier is 2⁻⁵², not 0.
    assert.equal(exactMultiplierSign(IDENTITY_3, IDENTITY_3, [-1 - 2 ** -52, 0, 0], [1, 0, 0], 0), 1);
    assert.equal(exactMultiplierSign(IDENTITY_3, IDENTITY_3, [-1, 0, 0], [1, 0, 0], 0), 0);
  });

  it("carries a product that rounds to 1 exactly", () => {
    // −x ≤ 0 with Q = 1 + ε, x = 1 − ε, c = −1: the gradient is −ε², which rounds to 0, so the multiplier is −ε².
    const e = Number.EPSILON;
    assert.equal(exactMultiplierSign([[-1]], [[1 + e]], [-1], [1 - e], 0), -1);
  });
});

describe("exactMultiplierSign: inputs it cannot certify, and extreme doubles", () => {
  it("is undefined unless the normals are n independent rows", () => {
    assert.equal(exactMultiplierSign([[1, 0, 0]], IDENTITY_3, [0, 0, 0], [0, 0, 0], 0), undefined);
    assert.equal(
      exactMultiplierSign(
        [
          [1, 0, 0],
          [2, 0, 0],
          [0, 0, 1],
        ],
        IDENTITY_3,
        [0, 0, 0],
        [0, 0, 0],
        0,
      ),
      undefined,
    );
  });

  it("is undefined for an index outside the working set", () => {
    assert.equal(exactMultiplierSign(IDENTITY_3, IDENTITY_3, [0, 0, 0], [0, 0, 0], 3), undefined);
    assert.equal(exactMultiplierSign(IDENTITY_3, IDENTITY_3, [0, 0, 0], [0, 0, 0], -1), undefined);
  });

  it("reads subnormal and huge entries exactly", () => {
    assert.equal(exactMultiplierSign(IDENTITY_3, ZERO_3, [-(2 ** -1074), 0, 0], [0, 0, 0], 0), 1);
    assert.equal(exactMultiplierSign(IDENTITY_3, ZERO_3, [1e300, 0, 0], [0, 0, 0], 0), -1);
  });
});

describe("residualSign", () => {
  it("is the sign of normal·x − rhs for the doubles as stored", () => {
    assert.equal(residualSign([0.5, 0.25], 1, [1, 2]), 0);
    assert.equal(residualSign([], 0, []), 0);
    assert.equal(residualSign([0, 0, -1, 1], 1e16 + 100, [0, 0, 0, 1e16]), -1);
    assert.equal(residualSign([1], -(2 ** -1074), [0]), 1);
  });

  it("is not 0 where the rounded dot product lands on rhs but the exact one does not", () => {
    assert.equal(0.1 + 0.9, 1);
    assert.equal(residualSign([1, 1], 1, [0.1, 0.9]), 1);
    assert.equal(residualSign([1 + Number.EPSILON], 1, [1 - Number.EPSILON]), -1);
  });
});

describe("determinant", () => {
  it("is the whole-number determinant, row swaps and singular matrices included", () => {
    assert.equal(determinant([]), 1n);
    assert.equal(determinant([[-3n]]), -3n);
    assert.equal(
      determinant([
        [0n, 2n],
        [3n, 0n],
      ]),
      -6n,
    );
    assert.equal(
      determinant([
        [2n, 1n, 0n],
        [1n, 3n, 1n],
        [0n, 1n, 4n],
      ]),
      18n,
    );
    assert.equal(
      determinant([
        [1n, 2n],
        [2n, 4n],
      ]),
      0n,
    );
  });
});

describe("exactMultipliers", () => {
  it("solves Nᵀ·λ = −(Q·x + c) exactly and rounds each λ once", () => {
    // At x = 0 with Q = I: λ = −c over the unit rows, and over rows scaled by 2⁻¹⁰⁷⁴ it is −c · 2¹⁰⁷⁴ where that fits.
    assert.deepEqual(exactMultipliers(IDENTITY_3, IDENTITY_3, [1, -2, 0], [0, 0, 0]), [-1, 2, 0]);
    const tiny = IDENTITY_3.map((row) => row.map((value) => value * Number.MIN_VALUE));
    assert.deepEqual(exactMultipliers(tiny, ZERO_3, [-Number.MIN_VALUE, 0, -2 * Number.MIN_VALUE], [0, 0, 0]), [1, 0, 2]);
    // −(Q·x + c) at x = (1, 1, 1) with c = −(1 + ε, 1, 1): ε survives beside 1, and λ = 1/3 rounds once.
    assert.deepEqual(exactMultipliers(IDENTITY_3, ZERO_3, [-(1 + Number.EPSILON), -1, -1], [1, 1, 1]), [1 + Number.EPSILON, 1, 1]);
    assert.deepEqual(exactMultipliers([[3]], [[0]], [-1], [0]), [1 / 3]);
    // Q·x enters exactly: at x = (1 + ε, 1, 1) with Q = I and c = −(1, 1, 1), λ = (−ε, 0, 0).
    assert.deepEqual(exactMultipliers(IDENTITY_3, IDENTITY_3, [-1, -1, -1], [1 + Number.EPSILON, 1, 1]), [-Number.EPSILON, 0, 0]);
  });

  it("is ±Infinity only where the exact value rounds past the largest double, and undefined for a singular or short set", () => {
    // −(MAX_VALUE + 1) is past the largest double but rounds to it.
    assert.deepEqual(exactMultipliers([[1]], [[1]], [Number.MAX_VALUE], [1]), [-Number.MAX_VALUE]);
    assert.deepEqual(exactMultipliers([[Number.MIN_VALUE]], [[0]], [-(2 ** 1023)], [0]), [Infinity]);
    assert.deepEqual(exactMultipliers([[Number.MIN_VALUE]], [[0]], [2 ** 1023], [0]), [-Infinity]);
    assert.equal(
      exactMultipliers(
        [
          [1, 0],
          [2, 0],
        ],
        [
          [0, 0],
          [0, 0],
        ],
        [1, 1],
        [0, 0],
      ),
      undefined,
    );
    assert.equal(exactMultipliers([[1, 0]], ZERO_3, [1, 1], [0, 0]), undefined);
  });
});
