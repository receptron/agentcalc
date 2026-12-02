// scaledNumber (#468): a mantissa × 2^exponent is exact while the answer is in range, and an exponent
// past the number range is answered at once (it never steps through a huge exponent).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { normalised, plainValue, scaledExpOfNegative, timesPowerOfTwo } from "../../src/engine/functions/scaledNumber.ts";

describe("scaled numbers", () => {
  it("multiply by a power of two exactly, across the whole range", () => {
    assert.equal(timesPowerOfTwo(3, 10), 3072);
    assert.equal(timesPowerOfTwo(2 ** 1000, -2000), 2 ** -1000);
    assert.equal(timesPowerOfTwo(2 ** -1000, 2000), 2 ** 1000);
    assert.equal(timesPowerOfTwo(1, -1074), Number.MIN_VALUE);
  });

  it("answer Infinity or 0 at once for an exponent past the range, finite or not", () => {
    assert.equal(timesPowerOfTwo(1, 1e15), Number.POSITIVE_INFINITY);
    assert.equal(timesPowerOfTwo(-1, 1e15), Number.NEGATIVE_INFINITY);
    assert.equal(timesPowerOfTwo(1, -1e15), 0);
    assert.equal(timesPowerOfTwo(5, Number.POSITIVE_INFINITY), Number.POSITIVE_INFINITY);
    assert.equal(timesPowerOfTwo(5, Number.NEGATIVE_INFINITY), 0);
    assert.equal(timesPowerOfTwo(0, 1e15), 0);
  });

  it("keep a normalised mantissa near 1 and give the same value back", () => {
    const scaled = normalised({ mantissa: 2 ** 900, exponent: 7 });
    assert.ok(Math.abs(Math.log2(scaled.mantissa)) <= 500);
    assert.equal(plainValue(scaled), 2 ** 907);
  });

  it("give e^(−x) beyond the number range as a scaled number", () => {
    assert.equal(plainValue(scaledExpOfNegative(1)), Math.exp(-1));
    const tiny = scaledExpOfNegative(800);
    assert.ok(Math.abs(Math.log2(tiny.mantissa) + tiny.exponent + 800 / Math.LN2) < 1e-9);
  });
});
