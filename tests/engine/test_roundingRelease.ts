import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { blockingShareTaken, isRoundingRelease, isSameRowSet } from "../../src/engine/functions/rounding-release-math.ts";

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

// A step along y alone, from a point whose entries carry rounding of the given size.
const ALONG_Y = [0, 1];
const settled = [0, 0];
const drifted = (size: number): number[] => [size, size];
const onVertex = (): boolean => true;
const offVertex = (): boolean => false;
const unreached = (): boolean => {
  throw new Error("the vertex is checked only for a positive share");
};

describe("blockingShareTaken", () => {
  it("is 0 for a row the search did not release whose share is within its rounding and moves x by rounding alone", () => {
    assert.equal(blockingShareTaken([], { index: 9, length: 4.9e-13, lengthNoise: 5e-12 }, ALONG_Y, drifted(1e-12), onVertex), 0);
    assert.equal(blockingShareTaken([3], { index: 9, length: 1e-18, lengthNoise: 1e-18 }, ALONG_Y, drifted(1e-18), onVertex), 0);
    assert.equal(blockingShareTaken([], { index: 0, length: 0, lengthNoise: 0 }, ALONG_Y, settled, onVertex), 0);
  });

  it("is the share itself beyond its rounding", () => {
    assert.equal(blockingShareTaken([], { index: 9, length: 1e-17, lengthNoise: 1e-18 }, ALONG_Y, drifted(1), onVertex), 1e-17);
    assert.equal(blockingShareTaken([], { index: 2, length: 0.5, lengthNoise: 0 }, ALONG_Y, drifted(1), onVertex), 0.5);
    assert.equal(blockingShareTaken([], { index: 2, length: 3, lengthNoise: 1e-9 }, ALONG_Y, drifted(1e-9), onVertex), 3);
  });

  it("is the share itself where it moves an entry of x past that entry's rounding", () => {
    assert.equal(blockingShareTaken([], { index: 2, length: 0.5, lengthNoise: 1 }, ALONG_Y, drifted(1e-16), onVertex), 0.5);
    assert.equal(blockingShareTaken([], { index: 2, length: 5e307, lengthNoise: Infinity }, ALONG_Y, settled, onVertex), 5e307);
    assert.equal(blockingShareTaken([], { index: 2, length: 1e-12, lengthNoise: 1e-9 }, [1, -1], [1e-12, 1e-13], onVertex), 1e-12);
  });

  it("is the share itself where the row misses the vertex the held and released rows define", () => {
    assert.equal(blockingShareTaken([], { index: 9, length: 4.9e-13, lengthNoise: 5e-12 }, ALONG_Y, drifted(1e-12), offVertex), 4.9e-13);
    assert.equal(blockingShareTaken([], { index: 0, length: 0, lengthNoise: 0 }, ALONG_Y, settled, offVertex), 0);
    assert.equal(blockingShareTaken([], { index: 0, length: 0, lengthNoise: 0 }, ALONG_Y, settled, unreached), 0);
    assert.equal(blockingShareTaken([], { index: 0, length: -0, lengthNoise: 1 }, ALONG_Y, drifted(1), unreached), -0);
  });

  it("is the share itself for a row released at this x, however small", () => {
    assert.equal(blockingShareTaken([9], { index: 9, length: 4.9e-13, lengthNoise: 5e-12 }, ALONG_Y, drifted(1), onVertex), 4.9e-13);
    assert.equal(blockingShareTaken([4, 9], { index: 4, length: 1e-20, lengthNoise: 1e-18 }, ALONG_Y, drifted(1), onVertex), 1e-20);
  });

  it("keeps a share that rounding cannot tell from the step's own length", () => {
    assert.equal(blockingShareTaken([], { index: 1, length: Number.NaN, lengthNoise: 1 }, ALONG_Y, drifted(1), onVertex), Number.NaN);
    assert.equal(blockingShareTaken([], { index: 1, length: Infinity, lengthNoise: 1 }, ALONG_Y, drifted(1), onVertex), Infinity);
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
