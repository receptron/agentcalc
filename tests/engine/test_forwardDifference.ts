// SLSQP's gradient by forward differences, against scipy 1.18.1's approx_derivative (tests/tools/generate_forward_difference_reference.py).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { referenceCases } from "./referenceFixture.ts";
import { forwardGradient, SCIPY_STEP, scipyStep } from "../../src/engine/functions/forward-difference-math.ts";
import type { VariableBound } from "../../src/engine/functions/linear-program-math.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";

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
