import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { exactObjective } from "../../src/engine/functions/exact-objective-math.ts";

describe("exactObjective", () => {
  it("is ½·xᵀ·Q·x + c·x for plain values", () => {
    assert.equal(exactObjective([], [], []), 0);
    assert.equal(
      exactObjective(
        [
          [2, 0],
          [0, 4],
        ],
        [-1, 1],
        [1, 2],
      ),
      1 + 8 - 1 + 2,
    );
  });

  it("keeps what rounding the quadratic part first would cancel away", () => {
    const t = 2 ** 25;
    // ½·(2⁻⁵²)·t² survives beside 2.5t² − 2.5t² = 0.
    const q = [
      [1.5, 1],
      [1, 1.5 + 2 ** -52],
    ];
    assert.equal(exactObjective(q, [-1.25 * t, -1.25 * t], [t, t]), 0.125);
    // x² − x at x = 1 − ε is −ε + ε², a double; squaring x first in doubles loses the ε².
    assert.equal(exactObjective([[2]], [-1], [1 - Number.EPSILON]), -(Number.EPSILON - Number.EPSILON ** 2));
  });

  it("rounds once at the ends of the range", () => {
    assert.equal(exactObjective([[0]], [2 ** -1074], [2 ** -1]), 0);
    assert.equal(exactObjective([[0]], [2 ** -1074], [1]), 2 ** -1074);
    assert.equal(exactObjective([[2]], [0], [1e200]), Infinity);
  });
});
