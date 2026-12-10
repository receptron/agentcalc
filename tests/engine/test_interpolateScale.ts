// INTERPOLATE on known values far from 1 (each point worked on its two known values shifted near 1, the
// exact-shift rule of interpolationScale.ts), both ways, and over
// generated columns that INTERPOLATE of 2^b·y is 2^b·INTERPOLATE(y), bit for bit. Rerun a generated case with
// INTERPOLATE_SCALE_SEED=<seed>.
//
// The expected values are the line through the two known points worked in exact rationals:
//   python3 -c "from fractions import Fraction as F; lo, hi = F(1e308), F(-1.5e308);
//     print([float(lo + (hi - lo) * k / 3) for k in (1, 2)])"

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { exactShiftExponent } from "../../src/engine/functions/interpolationScale.ts";
import { interpolated } from "../../src/engine/functions/series-fill-math.ts";
import { timesPowerOfTwo } from "../../src/engine/functions/scaledNumber.ts";
import { NA_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { seededRandom, type Random } from "./seededRandom.ts";

const SMALLEST_NORMAL = 2 ** -1022;
const GENERATED_CASES = 400;
const MOST_CELLS = 12;
const MISSING_SHARE = 0.4;
// Values and answers stay within 2^±KEEP_WITHIN, so every one is a normal number before and after the shift.
const KEEP_WITHIN = 1000;
const SHIFT_WITHIN = 20;
// A line worked in floating point lands within a few units in the last place of the exact one.
const LAST_PLACE = 4 * Number.EPSILON;

const flat = (rows: readonly (readonly CellValue[])[]): CellValue[] => rows.map((row) => row[0] ?? "");
const filledColumn = (values: readonly (number | string)[]): CellValue[] =>
  flat(
    spilledBeside(
      `=INTERPOLATE(A1:A${values.length})`,
      values.map((value) => [value]),
    ),
  );
const near = (actual: CellValue, expected: number): void =>
  assert.ok(typeof actual === "number" && Math.abs(actual - expected) <= LAST_PLACE * Math.abs(expected), `${String(actual)} vs ${expected}`);

describe("exactShiftExponent", () => {
  it("is the power of two that brings the largest magnitude near 1 when every value comes back", () => {
    assert.equal(exactShiftExponent([3, -5, 0.5]), 2);
    assert.equal(exactShiftExponent([1e308, -1.5e308]), 1023);
    assert.equal(exactShiftExponent([1e-300, 2e-300]), -996);
    assert.equal(exactShiftExponent([1]), 0);
  });
  it("is null when the shift would lose a value, the one kept or the largest", () => {
    assert.equal(exactShiftExponent([5e-324, 1e308]), null);
    assert.equal(exactShiftExponent([SMALLEST_NORMAL, 1e300]), null);
    assert.equal(exactShiftExponent([1e300], [1e300, 5e-324]), null);
  });
  it("keeps the values given separately when they all come back", () => {
    assert.equal(exactShiftExponent([4], [4, 0.25, -3]), 2);
  });
});

describe("INTERPOLATE between known values far apart (#1375)", () => {
  it("answers the line through known values on both sides of 0 near the largest number", () => {
    assert.deepEqual(filledColumn([-1e308, "", 1e308]), [-1e308, 0, 1e308]);
    const [first, second] = filledColumn([1e308, "", "", -1.5e308]).slice(1, 3);
    near(first ?? "", 1.6666666666666666e307);
    near(second ?? "", -6.666666666666666e307);
  });
  it("answers as before between values near the largest number on one side, and for subnormal values", () => {
    assert.deepEqual(filledColumn([1.7e308, "", "", "", 1.6e308]), [1.7e308, 1.6749999999999999e308, 1.6499999999999999e308, 1.625e308, 1.6e308]);
    assert.deepEqual(filledColumn([5e-324, "", "", 2e-323]), [5e-324, 1e-323, 1.5e-323, 2e-323]);
  });
  it("works each point on its own two known values, so a huge value elsewhere in the column changes nothing", () => {
    const column = [1.5841791646148353e262, "", -1.0475723515599391e-46, "", "", "", "", -5.073941568518804e-50];
    assert.deepEqual(filledColumn(column).slice(3, 7), [-8.381593600793217e-47, -6.287463685987043e-47, -4.1933337711808674e-47, -2.0992038563746931e-47]);
  });
  it("keeps #N/A before the first known value and the last after it", () => {
    assert.deepEqual(interpolated(["", -1e308, "", 1e308, ""]), [NA_ERROR, -1e308, 0, 1e308, 1e308]);
  });
  it("works on the values as written when a shift would lose one, as main did", () => {
    assert.deepEqual(interpolated([5e-324, "", 1e308]), [5e-324, 5e307, 1e308]);
    assert.deepEqual(interpolated([1, "", 3]), [1, 2, 3]);
  });
});

const randomCell = (random: Random, exponent: number): number | string =>
  random() < MISSING_SHARE ? "" : (random() * 2 - 1) * 2 ** Math.floor(random() * 2 * exponent - exponent);

function generated(random: Random): { cells: (number | string)[]; b: number } {
  const exponent = 1 + Math.floor(random() * (KEEP_WITHIN - SHIFT_WITHIN));
  const cells = Array.from({ length: 1 + Math.floor(random() * MOST_CELLS) }, () => randomCell(random, exponent));
  const b = Math.floor(random() * (2 * SHIFT_WITHIN + 1)) - SHIFT_WITHIN;
  return { cells, b };
}

const isNormalOrZero = (value: CellValue): boolean => typeof value !== "number" || value === 0 || Math.abs(value) >= SMALLEST_NORMAL;
const shiftedCell = (cell: number | string, b: number): number | string => (typeof cell === "number" ? timesPowerOfTwo(cell, b) : cell);

const baseSeed = Number(process.env["INTERPOLATE_SCALE_SEED"] ?? Date.now() % 1_000_000);

describe(`INTERPOLATE shifts with the values, bit for bit (seed ${baseSeed})`, () => {
  it("INTERPOLATE(2^b·y) = 2^b·INTERPOLATE(y)", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const { cells, b } = generated(random);
      const base = interpolated(cells);
      const scaled = interpolated(cells.map((cell) => shiftedCell(cell, b)));
      assert.ok(Array.isArray(base) && Array.isArray(scaled), `seed ${baseSeed}: ${JSON.stringify(cells)}`);
      base.forEach((value, index) => {
        const expected = typeof value === "number" ? timesPowerOfTwo(value, b) : value;
        if (!isNormalOrZero(value) || !isNormalOrZero(expected)) return;
        assert.ok(
          Object.is(scaled[index], expected),
          `seed ${baseSeed}: ${JSON.stringify({ cells, b, index })} ${String(scaled[index])} vs ${String(expected)}`,
        );
      });
    });
  });
});
