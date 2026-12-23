// The restriction a ratio reading carries: the divisors and zero-power bases a part is an error at, and whether a
// reduced divisor keeps every zero of each.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fraction, type RationalPolynomial } from "../../src/engine/functions/rational-polynomial-math.ts";
import { joined, keepsRestriction, TOO_WIDE, zerosOf } from "../../src/engine/functions/symbolic-ratio-restriction.ts";

const poly = (...coefficients: number[]): RationalPolynomial => coefficients.map((c) => fraction(BigInt(c)));
const MAX_DEGREE = 30;
const ONE = poly(1);
const X = poly(0, 1);
const X_SQUARED = poly(0, 0, 1);

describe("symbolic-ratio-restriction", () => {
  it("keeps a divisor monic and none for a constant or the zero polynomial, and marks one past the degree limit", () => {
    assert.deepEqual(zerosOf(poly(0, 2), MAX_DEGREE), [X]);
    assert.deepEqual(zerosOf(X_SQUARED, MAX_DEGREE), [X_SQUARED]);
    assert.deepEqual(zerosOf(poly(5), MAX_DEGREE), []);
    assert.deepEqual(zerosOf([], MAX_DEGREE), []);
    assert.equal(zerosOf(X_SQUARED, 1), TOO_WIDE);
  });

  it("joins two restrictions with a shared divisor once, and marks one past the count limit", () => {
    assert.deepEqual(joined([X], [X], MAX_DEGREE), [X]);
    assert.deepEqual(joined([X], [poly(-1, 1)], MAX_DEGREE), [X, poly(-1, 1)]);
    assert.equal(joined([X], [poly(-1, 1)], 1), TOO_WIDE);
    assert.equal(joined(TOO_WIDE, [], MAX_DEGREE), TOO_WIDE);
    assert.equal(joined([], TOO_WIDE, MAX_DEGREE), TOO_WIDE);
  });

  it("keeps a ratio only where its reduced divisor has every zero", () => {
    assert.equal(keepsRestriction({ top: X, bottom: X }, [X], MAX_DEGREE), false);
    assert.equal(keepsRestriction({ top: poly(1), bottom: X }, [X], MAX_DEGREE), true);
    assert.equal(keepsRestriction({ top: X, bottom: X_SQUARED }, [X], MAX_DEGREE), true);
    assert.equal(keepsRestriction({ top: X, bottom: X_SQUARED }, [X_SQUARED], MAX_DEGREE), true);
    assert.equal(keepsRestriction({ top: X, bottom: poly(0, -1, 1) }, [X_SQUARED, poly(-1, 1)], MAX_DEGREE), false);
    assert.equal(keepsRestriction({ top: poly(1, 0, 1), bottom: poly(1, 0, 1) }, [poly(1, 0, 1)], MAX_DEGREE), false);
    assert.equal(keepsRestriction({ top: [], bottom: X }, [X], MAX_DEGREE), false);
    assert.equal(keepsRestriction({ top: [], bottom: ONE }, [], MAX_DEGREE), true);
    assert.equal(keepsRestriction({ top: poly(3), bottom: ONE }, TOO_WIDE, MAX_DEGREE), false);
  });

  it("declines a divisor past the degree limit unless there is nothing to keep", () => {
    assert.equal(keepsRestriction({ top: poly(1), bottom: X_SQUARED }, [X], 1), false);
    assert.equal(keepsRestriction({ top: poly(1), bottom: X_SQUARED }, [], 1), true);
  });
});
