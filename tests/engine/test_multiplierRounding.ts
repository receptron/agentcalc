import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { multiplierRounding } from "../../src/engine/functions/multiplier-rounding-math.ts";

describe("multiplierRounding", () => {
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
      ),
      [2 ** -260, 0],
    );
  });

  it("carries each entry's noise through its reach", () => {
    assert.deepEqual(multiplierRounding([[2, 0]], [3], [0]), [6, 0]);
  });

  it("adds the residual to the noise of the same entry", () => {
    assert.deepEqual(multiplierRounding([[-4, 1]], [1], [-2]), [12, 3]);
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
      ),
      [0, 18],
    );
  });

  it("is empty with no gradient entries", () => {
    assert.deepEqual(multiplierRounding([], [], []), []);
  });

  it("reads a noise or residual entry it is not given as 0", () => {
    assert.deepEqual(multiplierRounding([[1], [1]], [1], []), [1]);
  });

  it("reads a negative residual by its size", () => {
    assert.deepEqual(multiplierRounding([[1]], [0], [-4]), multiplierRounding([[1]], [0], [4]));
  });
});
