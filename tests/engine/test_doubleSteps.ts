// doubleStepsBetween against neighbours built by hand, both ways round, across zero, subnormals and extremes.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { doubleStepsBetween } from "./doubleSteps.ts";

const nextUp = (value: number): number => {
  const bits = new BigInt64Array(new Float64Array([value]).buffer);
  bits[0] = (bits[0] ?? 0n) + 1n;
  return new Float64Array(bits.buffer)[0] ?? Number.NaN;
};

describe("doubleStepsBetween", () => {
  it("counts neighbouring doubles as one step, either way round", () => {
    [1, 0.5, 4.13047714806791e-98, 1.7221787059e-313, Number.MIN_VALUE, Number.MAX_VALUE / 2].forEach((value) => {
      assert.equal(doubleStepsBetween(value, nextUp(value)), 1, String(value));
      assert.equal(doubleStepsBetween(nextUp(value), value), 1, String(value));
      assert.equal(doubleStepsBetween(-value, -nextUp(value)), 1, String(value));
    });
  });

  it("counts on the doubles' spacing, which relative error at EPSILON undercounts", () => {
    assert.equal(doubleStepsBetween(4.13047714806791e-98, 4.130477148067914e-98), 6);
    assert.equal(doubleStepsBetween(1, 1 + Number.EPSILON), 1);
    assert.equal(doubleStepsBetween(1, 1 - Number.EPSILON), 2);
  });

  it("crosses zero and counts subnormal units", () => {
    assert.equal(doubleStepsBetween(0, -0), 0);
    assert.equal(doubleStepsBetween(-Number.MIN_VALUE, Number.MIN_VALUE), 2);
    assert.equal(doubleStepsBetween(0, 8 * Number.MIN_VALUE), 8);
    assert.equal(doubleStepsBetween(2.5e-323, 4e-323), 3);
  });

  it("is 0 for a double and itself, and infinite beside NaN", () => {
    [0, 1, -1, Number.MAX_VALUE, Number.POSITIVE_INFINITY].forEach((value) => assert.equal(doubleStepsBetween(value, value), 0));
    assert.equal(doubleStepsBetween(Number.NaN, 1), Number.POSITIVE_INFINITY);
    assert.equal(doubleStepsBetween(1, Number.NaN), Number.POSITIVE_INFINITY);
    assert.equal(doubleStepsBetween(Number.MAX_VALUE, Number.POSITIVE_INFINITY), 1);
  });
});
