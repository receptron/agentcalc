import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isExactlySemidefinite } from "../../src/engine/functions/exact-semidefinite-math.ts";

const ULP_1 = 2 ** -52;

describe("isExactlySemidefinite: matrices it accepts", () => {
  it("accepts definite, singular and zero matrices", () => {
    assert.equal(isExactlySemidefinite([]), true);
    assert.equal(isExactlySemidefinite([[0]]), true);
    assert.equal(
      isExactlySemidefinite([
        [0, 0],
        [0, -0],
      ]),
      true,
    );
    assert.equal(
      isExactlySemidefinite([
        [2, 1],
        [1, 2],
      ]),
      true,
    );
    assert.equal(
      isExactlySemidefinite([
        [4, 2],
        [2, 1],
      ]),
      true,
    );
    assert.equal(
      isExactlySemidefinite([
        [0, 0],
        [0, 3],
      ]),
      true,
    );
  });

  it("accepts a singular matrix whose determinant rounds below 0", () => {
    // 25·8·32 + … over doubles, the #305 program's curvature: rank 2, exactly semidefinite.
    assert.equal(
      isExactlySemidefinite([
        [25, 14, 28],
        [14, 8, 16],
        [28, 16, 32],
      ]),
      true,
    );
    assert.equal(
      isExactlySemidefinite([
        [1, 1],
        [1, 1 + ULP_1],
      ]),
      true,
    );
  });

  it("reads subnormal and huge entries exactly", () => {
    assert.equal(
      isExactlySemidefinite([
        [2 ** -1074, 0],
        [0, 1e300],
      ]),
      true,
    );
  });
});

describe("isExactlySemidefinite: matrices it refuses", () => {
  it("refuses a negative curvature however small", () => {
    assert.equal(
      isExactlySemidefinite([
        [1, 0],
        [0, -1e-12],
      ]),
      false,
    );
    assert.equal(
      isExactlySemidefinite([
        [1, 1],
        [1, 1 - ULP_1],
      ]),
      false,
    );
    assert.equal(
      isExactlySemidefinite([
        [1, 2],
        [2, 1],
      ]),
      false,
    );
  });

  it("refuses a zero diagonal beside a nonzero entry", () => {
    assert.equal(
      isExactlySemidefinite([
        [0, 1],
        [1, 0],
      ]),
      false,
    );
    assert.equal(
      isExactlySemidefinite([
        [1, 0, 0],
        [0, 0, 2 ** -1074],
        [0, 2 ** -1074, 0],
      ]),
      false,
    );
  });

  it("refuses a matrix that is not exactly symmetric, square or finite", () => {
    assert.equal(
      isExactlySemidefinite([
        [1, 0.1],
        [0.1 + 2 ** -56, 1],
      ]),
      false,
    );
    assert.equal(isExactlySemidefinite([[1, 0]]), false);
    assert.equal(isExactlySemidefinite([[Infinity]]), false);
    assert.equal(isExactlySemidefinite([[Number.NaN]]), false);
  });
});
