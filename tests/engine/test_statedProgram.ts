// Whether a point meets a linear program as stated, each row in its own terms: what it accepts and what it refuses.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { meetsStatedBound, meetsStatedProgram, meetsStatedRow } from "../../src/engine/functions/stated-program-math.ts";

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

  it("puts the allowance at the row's size: at 1 + 1.5e-9 within, at 1 + 3e-9 past", () => {
    assert.ok(meetsStatedRow([1], 1, [1 + 1.5e-9], false, TOLERANCE));
    assert.ok(!meetsStatedRow([1], 1, [1 + 3e-9], false, TOLERANCE));
  });

  it("keeps a miss exactly at the allowance, and refuses one past it by the smallest term", () => {
    assert.ok(meetsStatedRow([5], 0, [1e-9], false, TOLERANCE));
    assert.ok(meetsStatedRow([1, 1e-20], 0, [1e-9, 1e-9], false, TOLERANCE));
    assert.ok(!meetsStatedRow([3, 1e-25], 0, [1e-9, 1], false, TOLERANCE));
  });

  it("compares the miss and the allowance without overflow or underflow", () => {
    assert.ok(!meetsStatedRow([-9e307, 0], -9e307, [0, -9e307], false, TOLERANCE));
    assert.ok(!meetsStatedRow([5e-324], 0, [0.5], false, TOLERANCE));
    assert.ok(meetsStatedRow([5e-324], 0, [0], false, TOLERANCE));
    assert.ok(meetsStatedRow([1e154, 1e154], 0, [1e154, -1e154], true, TOLERANCE));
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

describe("meetsStatedBound", () => {
  it("judges each bound as a row: met, or past by the row's own share, and refused past more", () => {
    assert.ok(meetsStatedBound({ lower: 0, upper: 1 }, 1, TOLERANCE));
    assert.ok(meetsStatedBound({ lower: 0, upper: 1 }, 1 + 1.5e-9, TOLERANCE));
    assert.ok(!meetsStatedBound({ lower: 0, upper: 1 }, 1 + 3e-9, TOLERANCE));
    assert.ok(meetsStatedBound({ lower: 0, upper: 1e10 }, 1e10 + 1, TOLERANCE));
    assert.ok(!meetsStatedBound({ lower: 0, upper: 0 }, 1e-6, TOLERANCE));
    assert.ok(meetsStatedBound(unbounded, 1e300, TOLERANCE));
  });

  it("judges the lower bound too, past rounding around 0 only", () => {
    assert.ok(meetsStatedBound(unbounded, -1e-17, TOLERANCE));
    assert.ok(!meetsStatedBound(unbounded, -1, TOLERANCE));
    assert.ok(!meetsStatedBound({ lower: 5, upper: 10 }, 4.9, TOLERANCE));
    assert.ok(meetsStatedBound({ lower: Number.NEGATIVE_INFINITY, upper: Number.POSITIVE_INFINITY }, -1e300, TOLERANCE));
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
