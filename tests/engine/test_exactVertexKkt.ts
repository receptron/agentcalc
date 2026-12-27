// Whether an exact rational point is an exact KKT point (exact-vertex-kkt-math.ts), read bit for bit.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isExactKktAt } from "../../src/engine/functions/exact-vertex-kkt-math.ts";

const below = (normal: number[], rhs: number): { normal: number[]; rhs: number; equality: boolean } => ({ normal, rhs, equality: false });
const on = (normal: number[], rhs: number): { normal: number[]; rhs: number; equality: boolean } => ({ normal, rhs, equality: true });
const IDENTITY = [
  [1, 0],
  [0, 1],
];
// Minimise ½‖x‖² − x₀ − x₁ (unconstrained minimum (1, 1)) over x₀ ≤ ½, x₁ ≤ ¾: the vertex (½, ¾) is optimal.
const ROWS = [below([1, 0], 0.5), below([0, 1], 0.75)];
const C = [-1, -1];
const point = (numerators: bigint[], denominator: bigint): { numerators: bigint[]; denominator: bigint } => ({ numerators, denominator });

describe("isExactKktAt", () => {
  it("is true at the optimal vertex, whatever the denominator's sign", () => {
    assert.equal(isExactKktAt(ROWS, [0, 1], IDENTITY, C, point([2n, 3n], 4n)), true);
    assert.equal(isExactKktAt(ROWS, [0, 1], IDENTITY, C, point([-2n, -3n], -4n)), true);
  });

  it("is true for a multiplier exactly 0, and for an equality whatever its multiplier's sign", () => {
    assert.equal(isExactKktAt([below([1, 0], 1), below([0, 1], 0.75)], [0, 1], IDENTITY, C, point([4n, 3n], 4n)), true);
    assert.equal(isExactKktAt([on([1, 0], 2), below([0, 1], 0.75)], [0, 1], IDENTITY, C, point([8n, 3n], 4n)), true);
  });

  it("is false where a working inequality's multiplier is negative, however little", () => {
    assert.equal(isExactKktAt([below([1, 0], 2), below([0, 1], 0.75)], [0, 1], IDENTITY, C, point([8n, 3n], 4n)), false);
    const nearOne = 1 + 2 ** -52;
    assert.equal(isExactKktAt([below([1, 0], nearOne), below([0, 1], 0.75)], [0, 1], IDENTITY, C, point([2n ** 52n + 1n, 3n * 2n ** 50n], 2n ** 52n)), false);
  });

  it("is false where the point misses a working row or breaks another row, however little", () => {
    assert.equal(isExactKktAt(ROWS, [0, 1], IDENTITY, C, point([2n ** 52n + 1n, 3n * 2n ** 51n], 2n ** 53n)), false);
    assert.equal(isExactKktAt([...ROWS, below([1, 1], 1.25 - 2 ** -50)], [0, 1], IDENTITY, C, point([2n, 3n], 4n)), false);
    assert.equal(isExactKktAt([...ROWS, below([1, 1], 1.25)], [0, 1], IDENTITY, C, point([2n, 3n], 4n)), true);
  });

  it("is false for a degenerate point or working set", () => {
    assert.equal(isExactKktAt(ROWS, [0, 1], IDENTITY, C, point([2n, 3n], 0n)), false);
    assert.equal(isExactKktAt(ROWS, [0], IDENTITY, C, point([2n, 3n], 4n)), false);
    assert.equal(isExactKktAt([below([1, 1], 1), below([2, 2], 2)], [0, 1], IDENTITY, C, point([2n, 2n], 4n)), false);
  });
});
