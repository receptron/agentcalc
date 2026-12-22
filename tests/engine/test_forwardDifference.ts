// SLSQP's gradient by forward differences, against scipy 1.18.1's approx_derivative (tests/tools/generate_forward_difference_reference.py).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { referenceCases } from "./referenceFixture.ts";
import { forwardGradient, forwardJacobian, SCIPY_STEP, scipyStep } from "../../src/engine/functions/forward-difference-math.ts";
import type { VariableBound } from "../../src/engine/functions/linear-program-math.ts";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";

interface GradientCase {
  x: number[];
  lower: (number | null)[];
  upper: (number | null)[];
  value: number;
  gradient: number[];
}

const isNumberList = (value: unknown): value is number[] => Array.isArray(value) && value.every((entry) => typeof entry === "number");
const isSideList = (value: unknown): value is (number | null)[] => Array.isArray(value) && value.every((entry) => entry === null || typeof entry === "number");
const isGradientCase = (value: unknown): value is GradientCase =>
  typeof value === "object" &&
  value !== null &&
  isNumberList(Reflect.get(value, "x")) &&
  isSideList(Reflect.get(value, "lower")) &&
  isSideList(Reflect.get(value, "upper")) &&
  typeof Reflect.get(value, "value") === "number" &&
  isNumberList(Reflect.get(value, "gradient"));

/** The generator's f, summed in the same order so it rounds alike to the bit. */
const f = (x: number[]): number => x.reduce((total, v) => total + (3 * v + 5e-4 * (v * v) + 1e-9 * (v * v * v)), 0);
const FREE: VariableBound = { lower: -Infinity, upper: Infinity };
const boxOf = (entry: GradientCase): VariableBound[] => entry.x.map((_, k) => ({ lower: entry.lower[k] ?? -Infinity, upper: entry.upper[k] ?? Infinity }));

describe("the forward-difference gradient against scipy's", () => {
  const cases = referenceCases("forward-difference-reference.json", isGradientCase);
  cases.forEach((entry, at) => {
    it(`case ${at}: x = ${JSON.stringify(entry.x)}`, () => {
      assert.equal(f(entry.x), entry.value);
      assert.deepEqual(forwardGradient(f, entry.x, entry.value, boxOf(entry)), entry.gradient);
    });
  });
});

describe("scipy's step", () => {
  it("is √ε, or √ε of |x| toward x's sign where √ε rounds away", () => {
    assert.equal(scipyStep(0, FREE), SCIPY_STEP);
    assert.equal(scipyStep(-3, FREE), SCIPY_STEP);
    assert.equal(scipyStep(1e9, FREE), SCIPY_STEP * 1e9);
    assert.equal(scipyStep(-1e20, FREE), -SCIPY_STEP * 1e20);
  });

  it("turns back at a side it would cross, and takes the whole room where neither side has the step", () => {
    assert.equal(scipyStep(1, { lower: -Infinity, upper: 1 }), -SCIPY_STEP);
    assert.equal(scipyStep(0, { lower: 0, upper: 1e-10 }), 1e-10);
    assert.equal(scipyStep(0, { lower: -1e-10, upper: 1e-11 }), -1e-10);
    assert.equal(scipyStep(2, { lower: 2, upper: 2 }), 0);
  });
});

describe("the forward-difference gradient where f or the box is awkward", () => {
  it("samples only inside the box, and finds no slope in a coordinate the box pins", () => {
    const seen: number[] = [];
    const watched = (x: number[]): number => {
      seen.push(x[0] ?? Number.NaN);
      return x[0] ?? 0;
    };
    const side = { lower: -0.000001, upper: 0.0000001 };
    forwardGradient(watched, [-0.000001], -0.000001, [side]);
    assert.ok(
      seen.every((value) => value >= side.lower && value <= side.upper),
      String(seen),
    );
    const points: number[][] = [];
    const product = (x: number[]): number => {
      points.push(x);
      return (x[0] ?? 0) * (x[1] ?? 0);
    };
    assert.deepEqual(
      forwardGradient(product, [1, 2], 2, [
        { lower: 1, upper: Infinity },
        { lower: 2, upper: 2 },
      ]),
      [((1 + SCIPY_STEP) * 2 - 2) / (1 + SCIPY_STEP - 1), 0],
    );
    assert.ok(
      points.every(([first, second]) => (first ?? 0) >= 1 && second === 2),
      "never steps out of the box",
    );
    assert.deepEqual(
      forwardGradient(() => 123456, [1], 123456, [{ lower: 1, upper: 1 }]),
      [0],
    );
    assert.deepEqual(
      forwardGradient(() => 123456, [1], 123456, [{ lower: 1, upper: Infinity }]),
      [0],
    );
  });

  it("steps back where f is not finite ahead, and is #NUM! where it is finite on neither side", () => {
    const rightOnly = (x: number[]): number => ((x[0] ?? 0) > 0 ? Infinity : 3 * (x[0] ?? 0));
    const slope = forwardGradient(rightOnly, [0], 0, [FREE]);
    assert.ok(Array.isArray(slope) && Math.abs((slope[0] ?? 0) - 3) < 1e-6, String(slope));
    assert.equal(
      forwardGradient(() => Number.NaN, [0], 0, [FREE]),
      NUM_ERROR,
    );
    assert.deepEqual(forwardGradient(f, [], 0, []), []);
  });
});

describe("forwardJacobian samples g where scipy's forward difference does", () => {
  const OPEN: VariableBound = { lower: -Infinity, upper: Infinity };
  /** g wrapped to record each point it is called at. */
  const traced = (g: (x: number[]) => number[] | typeof DIV_ZERO_ERROR): { calls: number[][]; g: typeof g } => {
    const calls: number[][] = [];
    return { calls, g: (x) => (calls.push(x), g(x)) };
  };

  it("divides by the width the step really lands at, where rounding makes it larger than asked", () => {
    const x = 2 ** 27 + 2 ** -25;
    assert.equal(x + SCIPY_STEP - x, 2 * SCIPY_STEP);
    assert.deepEqual(
      forwardJacobian(([p = 0]) => [p], [x], [x], [OPEN]),
      { rows: [[1]], fellBack: false },
    );
  });

  it("steps each coordinate ahead by scipy's step, one call per coordinate, the others held", () => {
    const { calls, g } = traced(([a = 0, b = 0]) => [a * b, a + 3 * b]);
    const jacobian = forwardJacobian(g, [1, 2], [2, 7], [OPEN, OPEN]);
    assert.deepEqual(calls, [
      [1 + scipyStep(1, OPEN), 2],
      [1, 2 + scipyStep(2, OPEN)],
    ]);
    assert.ok(!isSpreadsheetErrorValue(jacobian) && !jacobian.fellBack);
    [2, 1, 1, 3].forEach((expected, at) => assert.ok(Math.abs((jacobian.rows.flat()[at] ?? Number.NaN) - expected) < 1e-6, String(jacobian.rows)));
  });

  it("turns back at an upper bound, shortens to the wider side of a box narrower than the step, and leaves a fixed coordinate alone", () => {
    const { calls, g } = traced(([a = 0, b = 0, c = 0]) => [a + 2 * b + 3 * c]);
    const narrow = { lower: 1 - 1e-9, upper: 1 + 3e-9 };
    const box = [{ lower: 0, upper: 1 }, narrow, { lower: 5, upper: 5 }];
    const jacobian = forwardJacobian(g, [1, 1, 5], [18], box);
    assert.deepEqual(calls, [
      [1 - scipyStep(1, OPEN), 1, 5],
      [1, narrow.upper, 5],
    ]);
    const expected = [1, 2, 0];
    assert.ok(!isSpreadsheetErrorValue(jacobian), JSON.stringify(jacobian));
    // A step turned back by the box is scipy's own, not a retry after g failed.
    assert.equal(jacobian.fellBack, false);
    expected.forEach((entry, at) => assert.ok(Math.abs((jacobian.rows[0]?.[at] ?? Number.NaN) - entry) < 1e-6, String(jacobian.rows)));
  });

  it("retries the step back where g fails ahead, and keeps g's error where it fails on both sides", () => {
    const ahead = traced(([a = 0]) => (a > 1 ? DIV_ZERO_ERROR : [a]));
    const retried = forwardJacobian(ahead.g, [1], [1], [OPEN]);
    assert.deepEqual(ahead.calls, [[1 + scipyStep(1, OPEN)], [1 - scipyStep(1, OPEN)]]);
    assert.ok(!isSpreadsheetErrorValue(retried) && Math.abs((retried.rows[0]?.[0] ?? Number.NaN) - 1) < 1e-6, JSON.stringify(retried));
    assert.equal(retried.fellBack, true);
    assert.equal(
      forwardJacobian(() => DIV_ZERO_ERROR, [1], [1], [OPEN]),
      DIV_ZERO_ERROR,
    );
  });
});
