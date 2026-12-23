// The restriction a ratio reading carries: square-free zeros of divisors and zero-power bases, and whether a reduced
// divisor keeps them.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fraction, type RationalPolynomial } from "../../src/engine/functions/rational-polynomial-math.ts";
import { joined, keepsRestriction, TOO_WIDE, zerosOf } from "../../src/engine/functions/symbolic-ratio-restriction.ts";

const poly = (...coefficients: number[]): RationalPolynomial => coefficients.map((c) => fraction(BigInt(c)));
const MAX_DEGREE = 60;
const ONE = poly(1);
const X = poly(0, 1);

describe("symbolic-ratio-restriction", () => {
  it("keeps each zero once and none for a constant or the zero polynomial", () => {
    assert.deepEqual(zerosOf(poly(0, 0, 1), MAX_DEGREE), X);
    assert.deepEqual(zerosOf(poly(1, 2, 1), MAX_DEGREE), poly(1, 1));
    assert.deepEqual(zerosOf(poly(5), MAX_DEGREE), ONE);
    assert.deepEqual(zerosOf([], MAX_DEGREE), ONE);
  });

  it("joins two restrictions with their common zeros once, and marks one past the degree limit", () => {
    assert.deepEqual(joined(X, poly(0, 1), MAX_DEGREE), X);
    assert.deepEqual(joined(X, poly(-1, 1), MAX_DEGREE), poly(0, -1, 1));
    assert.equal(joined(X, poly(-1, 1), 1), TOO_WIDE);
    assert.equal(joined(TOO_WIDE, ONE, MAX_DEGREE), TOO_WIDE);
    assert.equal(joined(ONE, TOO_WIDE, MAX_DEGREE), TOO_WIDE);
  });

  it("keeps a ratio only where its reduced divisor has every zero", () => {
    assert.equal(keepsRestriction({ top: X, bottom: X }, X), false);
    assert.equal(keepsRestriction({ top: poly(1), bottom: X }, X), true);
    assert.equal(keepsRestriction({ top: X, bottom: poly(0, 0, 1) }, X), true);
    assert.equal(keepsRestriction({ top: poly(1, 0, 1), bottom: poly(1, 0, 1) }, poly(1, 0, 1)), false);
    assert.equal(keepsRestriction({ top: [], bottom: X }, X), false);
    assert.equal(keepsRestriction({ top: [], bottom: ONE }, ONE), true);
    assert.equal(keepsRestriction({ top: poly(3), bottom: ONE }, TOO_WIDE), false);
  });
});
