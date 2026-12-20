import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isRoundingRelease, isSignOpen } from "../../src/engine/functions/rounding-release-math.ts";

describe("isRoundingRelease", () => {
  it("is true when the released constraint blocks the step at length 0", () => {
    assert.equal(isRoundingRelease(5, { index: 5, length: 0, lengthNoise: 0 }, false), true);
    assert.equal(isRoundingRelease(5, { index: 5, length: 0, lengthNoise: 0 }, true), true);
  });

  it("is true when the released constraint blocks within the length's rounding", () => {
    assert.equal(isRoundingRelease(2, { index: 2, length: 1e-20, lengthNoise: 1e-18 }, false), true);
    assert.equal(isRoundingRelease(2, { index: 2, length: 1e-18, lengthNoise: 1e-18 }, false), true);
  });

  it("is false when the released constraint blocks beyond the length's rounding", () => {
    assert.equal(isRoundingRelease(2, { index: 2, length: 1e-17, lengthNoise: 1e-18 }, false), false);
    assert.equal(isRoundingRelease(2, { index: 2, length: 0.5, lengthNoise: 0 }, false), false);
  });

  it("is false past the full step a non-ray takes, however large the length's rounding", () => {
    assert.equal(isRoundingRelease(3, { index: 3, length: 1, lengthNoise: 4 }, false), false);
    assert.equal(isRoundingRelease(3, { index: 3, length: 2, lengthNoise: 4 }, true), true);
  });

  it("is false when another constraint blocks, even at length 0", () => {
    assert.equal(isRoundingRelease(5, { index: 4, length: 0, lengthNoise: 0 }, false), false);
  });

  it("is false when nothing blocks the step", () => {
    assert.equal(isRoundingRelease(5, undefined, false), false);
  });

  it("reads index 0 as a constraint like any other", () => {
    assert.equal(isRoundingRelease(0, { index: 0, length: 0, lengthNoise: 0 }, false), true);
  });
});

describe("isSignOpen", () => {
  it("is open where the correction brings a tiny negative back to 0", () => {
    assert.equal(isSignOpen({ value: -(2 ** -260), noise: 0, correction: 2 ** -260, correctionRounding: 0 }), true);
  });

  it("is open where the corrected value is within the correction's size", () => {
    assert.equal(isSignOpen({ value: -1e-30, noise: 0, correction: 0.9e-30, correctionRounding: 0 }), true);
  });

  it("is settled for a multiplier the correction leaves clearly negative", () => {
    assert.equal(isSignOpen({ value: -0.9, noise: 1e-14, correction: -0.1, correctionRounding: 0 }), false);
    assert.equal(isSignOpen({ value: -1, noise: 0, correction: 0, correctionRounding: 0 }), false);
  });

  it("counts the noise and the correction's rounding toward an open sign", () => {
    assert.equal(isSignOpen({ value: -2, noise: 1, correction: 0, correctionRounding: 1 }), true);
    assert.equal(isSignOpen({ value: -2, noise: 1, correction: 0, correctionRounding: 0.5 }), false);
  });

  it("is open at exactly 0", () => {
    assert.equal(isSignOpen({ value: 0, noise: 0, correction: 0, correctionRounding: 0 }), true);
  });
});
