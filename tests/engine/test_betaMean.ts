// betaMeanWithoutOverflow against α/(α + β) where that sum is finite, and against the limit where it is not.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { betaMeanWithoutOverflow } from "../../src/engine/functions/beta-mean-math.ts";

const close = (found: number, expected: number): boolean => Math.abs(found - expected) <= 4 * Number.EPSILON * Math.abs(expected);

describe("betaMeanWithoutOverflow", () => {
  it("agrees with α/(α + β) where the sum is finite, either shape the larger", () => {
    [
      [1, 1],
      [0.5, 1],
      [3, 7],
      [1e-200, 1e-200],
      [1, 1e15],
      [2e-100, 1e-100],
    ].forEach(([alpha = 0, beta = 0]) => {
      assert.ok(close(betaMeanWithoutOverflow(alpha, beta), alpha / (alpha + beta)), `${alpha}, ${beta}`);
      assert.ok(close(betaMeanWithoutOverflow(beta, alpha), beta / (alpha + beta)), `${beta}, ${alpha}`);
    });
  });

  it("answers ½ for equal shapes, up to the largest double", () => {
    [Number.MIN_VALUE, 1, 1e308, Number.MAX_VALUE].forEach((shape) => assert.equal(betaMeanWithoutOverflow(shape, shape), 0.5));
  });

  it("keeps the mean where α + β or the larger ratio overflows", () => {
    assert.equal(betaMeanWithoutOverflow(Number.MAX_VALUE, Number.MAX_VALUE / 2), 2 / 3);
    assert.equal(betaMeanWithoutOverflow(Number.MAX_VALUE / 2, Number.MAX_VALUE), 1 / 3);
    assert.ok(close(betaMeanWithoutOverflow(0.5, 1e308), 0.5e-308), String(betaMeanWithoutOverflow(0.5, 1e308)));
    assert.equal(betaMeanWithoutOverflow(1e308, 0.5), 1);
  });

  it("lets a ratio below the smallest double round to 0, and keeps a subnormal one", () => {
    assert.equal(betaMeanWithoutOverflow(1e-200, 1e308), 0);
    assert.equal(betaMeanWithoutOverflow(Number.MIN_VALUE, 1), Number.MIN_VALUE);
    assert.equal(betaMeanWithoutOverflow(1, Number.MIN_VALUE), 1);
    assert.equal(betaMeanWithoutOverflow(8 * Number.MIN_VALUE, 2), 4 * Number.MIN_VALUE);
  });
});
