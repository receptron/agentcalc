// Whether a point meets a linear program as stated, each row in its own terms: what it accepts and what it refuses.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { meetsStatedProgram, meetsStatedRow, meetsUpperBound } from "../../src/engine/functions/stated-program-math.ts";

const TOLERANCE = 1e-9;
const unbounded = { lower: 0, upper: Number.POSITIVE_INFINITY };

describe("meetsStatedRow", () => {
  it("meets an inequality below or within its own share, and refuses a miss past it", () => {
    assert.ok(meetsStatedRow([1, 1], 2, [1, 0.5], false, TOLERANCE));
    assert.ok(meetsStatedRow([1, 1], 2, [1, 1 + 1e-10], false, TOLERANCE));
    assert.ok(!meetsStatedRow([1, 1], 2, [1, 1.001], false, TOLERANCE));
  });

  it("meets an equality from either side within its own share only", () => {
    assert.ok(meetsStatedRow([2], 4, [2 - 1e-12], true, TOLERANCE));
    assert.ok(!meetsStatedRow([2], 4, [1.5], true, TOLERANCE));
    assert.ok(!meetsStatedRow([1], 1, [0], true, TOLERANCE));
  });

  it("judges a row of tiny coefficients by its own size, not by 1", () => {
    assert.ok(!meetsStatedRow([1e-10], 1e-8, [0], true, TOLERANCE));
    assert.ok(meetsStatedRow([1e-10], 1e-8, [100], true, TOLERANCE));
  });

  it("does not judge rounding around 0 against itself", () => {
    assert.ok(meetsStatedRow([1, 6, 7], 0, [1e-17, -1e-18, 0], true, TOLERANCE));
    assert.ok(!meetsStatedRow([1, 6, 7], 0, [1e-3, 0, 0], true, TOLERANCE));
  });

  it("works the sum exactly, so cancelling products keep their small part", () => {
    assert.ok(meetsStatedRow([1, 1, 1], 1, [1e20, 1, -1e20], true, 0));
    assert.ok(!meetsStatedRow([1, 1, 1], 0, [1e20, 1, -1e20], true, 0));
    assert.ok(meetsStatedRow([1, 1, -1], 1, [1e20, 1, 1e20], true, 0));
  });

  it("always meets a right side of +∞, and never a right side that is −∞ or not a number", () => {
    assert.ok(meetsStatedRow([1], Number.POSITIVE_INFINITY, [1e300], false, TOLERANCE));
    assert.ok(!meetsStatedRow([1], Number.NEGATIVE_INFINITY, [0], false, TOLERANCE));
    assert.ok(!meetsStatedRow([1], Number.NaN, [0], false, TOLERANCE));
    assert.ok(!meetsStatedRow([1], Number.POSITIVE_INFINITY, [0], true, TOLERANCE));
  });
});

describe("meetsUpperBound", () => {
  it("meets a value at or below its upper bound, or past it by its own share, and refuses more", () => {
    assert.ok(meetsUpperBound({ lower: 0, upper: 1 }, 1, TOLERANCE));
    assert.ok(meetsUpperBound({ lower: 0, upper: 1e10 }, 1e10 + 1, TOLERANCE));
    assert.ok(!meetsUpperBound({ lower: 0, upper: 1 }, 1.001, TOLERANCE));
    assert.ok(!meetsUpperBound({ lower: 0, upper: 0 }, 1e-6, TOLERANCE));
    assert.ok(meetsUpperBound(unbounded, 1e300, TOLERANCE));
  });
});

describe("meetsStatedProgram", () => {
  const empty = { coefficients: [], rhs: [] };

  it("refuses a point a large right side elsewhere would excuse", () => {
    const program = { inequalities: empty, equalities: { coefficients: [[1], [1]], rhs: [0, 1] }, bounds: [{ lower: 0, upper: 1e10 }] };
    assert.ok(!meetsStatedProgram(program, [0], TOLERANCE));
    assert.ok(!meetsStatedProgram(program, [1], TOLERANCE));
  });

  it("accepts a point meeting every row and upper bound", () => {
    const program = {
      inequalities: { coefficients: [[1, 1]], rhs: [4] },
      equalities: { coefficients: [[1, -1]], rhs: [0] },
      bounds: [unbounded, { lower: 0, upper: 3 }],
    };
    assert.ok(meetsStatedProgram(program, [2, 2], TOLERANCE));
    assert.ok(!meetsStatedProgram(program, [2, 2.5], TOLERANCE));
    assert.ok(!meetsStatedProgram({ ...program, bounds: [unbounded, { lower: 0, upper: 1 }] }, [2, 2], TOLERANCE));
  });

  it("refuses a point that is not finite", () => {
    const program = { inequalities: empty, equalities: empty, bounds: [unbounded] };
    assert.ok(meetsStatedProgram(program, [0], TOLERANCE));
    assert.ok(!meetsStatedProgram(program, [Number.NaN], TOLERANCE));
    assert.ok(!meetsStatedProgram(program, [Number.POSITIVE_INFINITY], TOLERANCE));
  });
});
