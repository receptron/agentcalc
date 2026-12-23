import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isRoundingRelease, isSameRowSet } from "../../src/engine/functions/rounding-release-math.ts";

describe("isRoundingRelease", () => {
  it("is true when the released constraint blocks the step at length 0", () => {
    assert.equal(isRoundingRelease([5], { index: 5, length: 0, lengthNoise: 0 }, false), true);
    assert.equal(isRoundingRelease([5], { index: 5, length: 0, lengthNoise: 0 }, true), true);
  });

  it("is true when the released constraint blocks within the length's rounding", () => {
    assert.equal(isRoundingRelease([2], { index: 2, length: 1e-20, lengthNoise: 1e-18 }, false), true);
    assert.equal(isRoundingRelease([2], { index: 2, length: 1e-18, lengthNoise: 1e-18 }, false), true);
  });

  it("is false when the released constraint blocks beyond the length's rounding", () => {
    assert.equal(isRoundingRelease([2], { index: 2, length: 1e-17, lengthNoise: 1e-18 }, false), false);
    assert.equal(isRoundingRelease([2], { index: 2, length: 0.5, lengthNoise: 0 }, false), false);
  });

  it("is false past the full step a non-ray takes, however large the length's rounding", () => {
    assert.equal(isRoundingRelease([3], { index: 3, length: 1, lengthNoise: 4 }, false), false);
    assert.equal(isRoundingRelease([3], { index: 3, length: 2, lengthNoise: 4 }, true), true);
  });

  it("is false when another constraint blocks, even at length 0", () => {
    assert.equal(isRoundingRelease([5], { index: 4, length: 0, lengthNoise: 0 }, false), false);
  });

  it("is false when nothing blocks the step", () => {
    assert.equal(isRoundingRelease([5], undefined, false), false);
  });

  it("is true when a row released earlier at the same point blocks, and false for one never released", () => {
    assert.equal(isRoundingRelease([9, 10], { index: 9, length: 0, lengthNoise: 0 }, false), true);
    assert.equal(isRoundingRelease([9, 10], { index: 10, length: 0, lengthNoise: 0 }, false), true);
    assert.equal(isRoundingRelease([9, 10], { index: 4, length: 0, lengthNoise: 0 }, false), false);
  });

  it("is false when nothing was released", () => {
    assert.equal(isRoundingRelease([], { index: 0, length: 0, lengthNoise: 0 }, false), false);
  });

  it("reads index 0 as a constraint like any other", () => {
    assert.equal(isRoundingRelease([0], { index: 0, length: 0, lengthNoise: 0 }, false), true);
  });
});

describe("isSameRowSet", () => {
  it("is true for the same rows in any order", () => {
    assert.equal(isSameRowSet([0, 4, 9, 10], [10, 0, 9, 4]), true);
    assert.equal(isSameRowSet([], []), true);
  });

  it("is false for a different row, one more or fewer, or an empty list against rows", () => {
    assert.equal(isSameRowSet([0, 4, 9], [0, 4, 10]), false);
    assert.equal(isSameRowSet([0, 4], [0, 4, 9]), false);
    assert.equal(isSameRowSet([0, 4, 9], [0, 4]), false);
    assert.equal(isSameRowSet([3], []), false);
  });
});
