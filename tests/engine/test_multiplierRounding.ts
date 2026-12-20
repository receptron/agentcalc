import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { multiplierRounding } from "../../src/engine/functions/multiplier-rounding-math.ts";

const SHARE = 2 ** -10;

describe("multiplierRounding", () => {
  it("gives a multiplier the gradient entry does not reach the solve's rounding of that entry's part", () => {
    // Entry 1 sets only the second multiplier, exactly; the solve can still leave a rounding of 5 in the first.
    assert.deepEqual(
      multiplierRounding(
        [
          [1, 0],
          [0, 1],
        ],
        [0, 5],
        [0, 0],
        SHARE,
      ),
      [5 * SHARE, 5 * SHARE],
    );
  });

  it("carries each entry's noise through its reach", () => {
    assert.deepEqual(multiplierRounding([[2, 0]], [0], [3], SHARE), [6, 0]);
  });

  it("scales the solve's share by the largest multiplier the entry moves", () => {
    assert.deepEqual(multiplierRounding([[-4, 1]], [2], [0], SHARE), [8 * SHARE, 8 * SHARE]);
  });

  it("is 0 where the gradient and its noise are 0", () => {
    assert.deepEqual(
      multiplierRounding(
        [
          [1, 7],
          [3, 1],
        ],
        [0, 0],
        [0, 0],
        SHARE,
      ),
      [0, 0],
    );
  });

  it("is only the carried noise with no solve share", () => {
    assert.deepEqual(
      multiplierRounding(
        [
          [1, 2],
          [3, 4],
        ],
        [9, 9],
        [1, 1],
        0,
      ),
      [4, 6],
    );
  });

  it("is empty with no gradient entries", () => {
    assert.deepEqual(multiplierRounding([], [], [], SHARE), []);
  });

  it("reads a gradient or noise entry it is not given as 0", () => {
    assert.deepEqual(multiplierRounding([[1], [1]], [4], [1], SHARE), [1 + 4 * SHARE]);
  });

  it("reads a negative gradient entry by its size", () => {
    assert.deepEqual(multiplierRounding([[1]], [-4], [0], SHARE), multiplierRounding([[1]], [4], [0], SHARE));
  });
});
