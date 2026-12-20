import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { multiplierRounding } from "../../src/engine/functions/multiplier-rounding-math.ts";

const SHARE = 2 ** -10;

describe("multiplierRounding: the solve's correction", () => {
  it("carries the solve's residual back to a multiplier whose gradient entry has no noise", () => {
    // λ₀ solved as −2⁻²⁶⁰ where it is exactly 0 leaves that residual on its own equation.
    assert.deepEqual(
      multiplierRounding(
        [
          [-1, 0],
          [0, 1],
        ],
        [0, 0],
        [2 ** -260, 0],
        0,
      ),
      [2 ** -260, 0],
    );
  });

  it("lets residual contributions that cancel cancel, keeping only the share of their terms", () => {
    assert.deepEqual(multiplierRounding([[1], [1]], [0, 0], [4, -4], SHARE), [8 * SHARE]);
  });

  it("adds the share of the correction's terms to the correction", () => {
    assert.deepEqual(multiplierRounding([[2], [1]], [0, 0], [1, 1], SHARE), [3 + 3 * SHARE]);
  });
});

describe("multiplierRounding: the gradient's noise and edge inputs", () => {
  it("carries each entry's noise through its reach, apart from the residual", () => {
    assert.deepEqual(multiplierRounding([[2, 0]], [3], [0], SHARE), [6, 0]);
    assert.deepEqual(multiplierRounding([[-4, 1]], [1], [-2], 0), [12, 3]);
  });

  it("is 0 where the noise and the residual are 0, whatever the reach", () => {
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

  it("is 0 for a multiplier no entry reaches", () => {
    assert.deepEqual(
      multiplierRounding(
        [
          [0, 1],
          [0, 2],
        ],
        [5, 5],
        [1, 1],
        0,
      ),
      [0, 18],
    );
  });

  it("is empty with no gradient entries", () => {
    assert.deepEqual(multiplierRounding([], [], [], SHARE), []);
  });

  it("reads a noise or residual entry it is not given as 0", () => {
    assert.deepEqual(multiplierRounding([[1], [1]], [1], [], SHARE), [1]);
  });

  it("reads a negative correction by its size", () => {
    assert.deepEqual(multiplierRounding([[1]], [0], [-4], SHARE), multiplierRounding([[1]], [0], [4], SHARE));
  });
});
