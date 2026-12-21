// Whether a point meets a linear program as stated, each row in its own terms: what it accepts and what it refuses.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import { isPlainlyMet, meetsExactly, meetsStatedBound, meetsStatedProgram, meetsStatedRow } from "../../src/engine/functions/stated-program-math.ts";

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

  it("counts a large value at its own size in the allowance", () => {
    assert.ok(meetsStatedRow([-1, -1], 0, [-1e10, 1e10 - 15], true, TOLERANCE));
    assert.ok(!meetsStatedRow([-1, -1], 0, [-1e10, 1e10 - 25], true, TOLERANCE));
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
    assert.ok(!isPlainlyMet([1, 1, 1], 0.5, [1e20, 1, -1e20], false, 0));
    assert.ok(!meetsStatedRow([1, 1, 1], 0.5, [1e20, 1, -1e20], false, 0));
  });

  it("always meets an inequality whose right side is +∞, and never an equality at +∞ or a right side of −∞ or NaN", () => {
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

const SEED = Number(process.env["STATED_SEED"] ?? 358);
const GENERATED_ROWS = 20_000;
const LONGEST_ROW = 6;

/** A double drawn across the range: whole numbers, decimals, wide, huge and subnormal values, and 0. */
function drawValue(random: Random): number {
  const kinds = [
    () => Math.floor(random() * 2 ** 53),
    () => Number((random() * 100).toFixed(3)),
    () => random() * 2 ** Math.floor(random() * 200 - 100),
    () => random() * 2 ** Math.floor(1000 + random() * 23),
    () => random() * 2 ** Math.floor(-1074 + random() * 60),
    () => 0,
  ];
  return (random() < 0.5 ? -1 : 1) * pick(random, kinds)();
}

/** A row, a point, a tolerance and a right side at, inside, just past or far from the allowance, each drawn apart. */
function drawRow(random: Random): { coefficients: number[]; x: number[]; rhs: number; equality: boolean; tolerance: number } {
  const coefficients = Array.from({ length: 1 + Math.floor(random() * LONGEST_ROW) }, () => drawValue(random));
  const x = coefficients.map(() => drawValue(random));
  const dot = coefficients.reduce((total, coefficient, index) => total + coefficient * (x[index] ?? 0), 0);
  const size = coefficients.reduce((total, coefficient, index) => total + Math.abs(coefficient) * Math.max(1, Math.abs(x[index] ?? 0)), 0);
  const tolerance = pick(random, [TOLERANCE, 0]);
  const rhs = pick(random, [dot, dot - tolerance * size, dot + tolerance * size, dot - 3 * TOLERANCE * size, drawValue(random)]);
  return { coefficients, x, rhs, equality: random() < 0.4, tolerance };
}

describe(`isPlainlyMet (seed ${SEED}; rerun with STATED_SEED=<seed>)`, () => {
  it("decides an ordinary dense row by itself, and leaves a miss past the allowance to the exact comparison", () => {
    const ones = Array.from({ length: 256 }, () => 1);
    const unreached = (): boolean => assert.fail("the exact comparison was reached");
    assert.ok(meetsStatedRow(ones, 256, ones, true, TOLERANCE, unreached));
    assert.ok(meetsStatedRow(ones, 300, ones, false, TOLERANCE, unreached));
    const reached: number[] = [];
    const recorded = (...args: Parameters<typeof meetsExactly>): boolean => (reached.push(1), meetsExactly(...args));
    assert.ok(!meetsStatedRow([1], 1 - 3e-9, [1], false, TOLERANCE, recorded));
    assert.ok(meetsStatedRow([5], 0, [1e-9], false, TOLERANCE, recorded));
    assert.equal(reached.length, 2);
  });

  it("never meets a row the exact comparison refuses, near the allowance or anywhere", () => {
    forTrials(SEED, GENERATED_ROWS, (random) => {
      const { coefficients, x, rhs, equality, tolerance } = drawRow(random);
      if (!Number.isFinite(rhs) || !isPlainlyMet(coefficients, rhs, x, equality, tolerance)) return;
      assert.ok(meetsExactly(coefficients, rhs, x, equality, tolerance), JSON.stringify({ coefficients, rhs, x, equality, tolerance }));
    });
  });
});
