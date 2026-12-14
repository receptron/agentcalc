// The power-of-two equilibration MINVERSE, MDETERM and MSOLVE eliminate on (and MCHOLESKY's even shift):
// its shifts on ordinary and extreme matrices, and, over generated matrices, that the four answer a matrix
// shifted by powers of two exactly as they answer the matrix, shifted back, digit for digit. The expected side
// is shifted by an exact oracle, rounded once, so a subnormal determinant is compared digit for digit too,
// and also against the exact determinant. Generated cases print their seed; rerun one with EQUILIBRATION_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { seededRandom, type Random } from "./seededRandom.ts";
import {
  determinantShift,
  equilibrated,
  halfScaleExponent,
  inverseShift,
  relativeTopExponent,
  scaleExponent,
} from "../../src/engine/functions/equilibration.ts";
import { determinant, inverse, type Matrix } from "../../src/engine/functions/matrix-math.ts";
import { cholesky, solveSystem } from "../../src/engine/functions/linear-algebra-math.ts";
import { timesPowerOfTwo } from "../../src/engine/functions/scaledNumber.ts";
import { atMost, distance, dyadicOf, exactDeterminant, exactSum, exactlyTimesPowerOfTwo, roundedToDouble, type Dyadic } from "./exactDyadic.ts";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";

const NUM_ERROR = "#NUM!";
const SMALLEST_NORMAL = 2 ** -1022;
const GENERATED_CASES = 300;
const MAX_SIDE = 7;
// Shifts that keep every entry, inverse entry and pivot of the generated matrices normal.
const LARGEST_SHIFT = 900;
// Half the smallest number: the most a single rounding into the subnormal numbers moves a value.
const HALF_SMALLEST: Dyadic = { integer: 1n, power: -1075 };
// Determinant shifts aim at 2^SUBNORMAL_AIM, give or take half of AIM_SPREAD binary places.
const SUBNORMAL_AIM = -1050;
const AIM_SPREAD = 60;
const EXACT_MAX_SIDE = 5;

const shiftedRows = (matrix: Matrix, exponents: readonly number[]): Matrix =>
  matrix.map((row, index) => row.map((value) => timesPowerOfTwo(value, -(exponents[index] ?? 0))));

const largestOf = (row: readonly number[]): number => row.reduce((largest, value) => Math.max(largest, Math.abs(value)), 0);

const isNormal = (value: number): boolean => Math.abs(value) >= SMALLEST_NORMAL && Number.isFinite(value);

const isNormalOrZero = (value: number): boolean => value === 0 || isNormal(value);

describe("equilibrated", () => {
  it("shifts each row's largest entry into [1, 2), and no column, on an ordinary matrix", () => {
    const matrix = [
      [3, -12, 0.5],
      [0.001, 0.002, -0.0007],
      [-640, 1, 2],
    ];
    const { matrix: shifted, rowExponents, columnExponents } = equilibrated(matrix);
    assert.deepEqual(rowExponents, [3, -9, 9]);
    assert.deepEqual(columnExponents, [0, 0, 0]);
    shifted.forEach((row) => assert.ok(largestOf(row) >= 1 && largestOf(row) < 2));
    assert.deepEqual(
      shiftedRows(
        shifted,
        rowExponents.map((exponent) => -exponent),
      ),
      matrix,
    );
  });

  it("brings entries near the largest number down exactly", () => {
    const matrix = [
      [1e308, 1e308],
      [1e308, -1e308],
    ];
    const balanced = equilibrated(matrix);
    assert.deepEqual(balanced.rowExponents, [1023, 1023]);
    assert.deepEqual(shiftedRows(balanced.matrix, [-1023, -1023]), matrix);
    assert.equal(determinantShift(balanced), 2046);
  });

  it("brings subnormal entries up, and leaves a row of zeros alone", () => {
    const { matrix, rowExponents } = equilibrated([
      [5e-324, 0],
      [0, 0],
    ]);
    assert.deepEqual(rowExponents, [-1074, 0]);
    assert.deepEqual(matrix, [
      [1, 0],
      [0, 0],
    ]);
  });

  it("shifts the columns too when a row spans past the range of a number, so no entry is lost", () => {
    const balanced = equilibrated([
      [3e200, 1e-200],
      [1e200, 2e-200],
    ]);
    assert.notDeepEqual(balanced.columnExponents, [0, 0]);
    balanced.matrix.flat().forEach((value) => assert.ok(isNormalOrZero(value) && Math.abs(value) < 2, String(value)));
    assert.equal(inverseShift(balanced, 1, 0), -((balanced.columnExponents[1] ?? 0) + (balanced.rowExponents[0] ?? 0)));
  });

  it("reads the top of MSOLVE's B column relative to A's rows, worked on exponents", () => {
    assert.equal(relativeTopExponent([3, 1e-300], [800, 10]), 1 - 800);
    assert.equal(relativeTopExponent([1e-300, 0.5], [-1000, 10]), Math.floor(Math.log2(1e-300)) + 1000);
    assert.equal(relativeTopExponent([5e-324, 0], [0, 0]), -1074);
    assert.equal(relativeTopExponent([0, -0], [5, 7]), null);
    assert.equal(relativeTopExponent([], []), null);
  });

  it("answers an empty matrix as empty, and a 0 shift for all-zero values", () => {
    assert.deepEqual(equilibrated([]), { matrix: [], rowExponents: [], columnExponents: [] });
    assert.equal(scaleExponent([]), 0);
    assert.equal(scaleExponent([0, -0]), 0);
    assert.equal(scaleExponent([-3, 2]), 1);
    assert.equal(halfScaleExponent([]), 0);
  });

  it("brings the largest entry into [1, 2) at every exponent, a value just below a power of two included", () => {
    const below = (power: number): number => 2 ** power * (1 - Number.EPSILON / 2);
    const [lowestNormal, highest] = [-1021, 1022];
    const exponents = Array.from({ length: highest - lowestNormal + 1 }, (_, at) => at + lowestNormal);
    exponents.forEach((power) => {
      [2 ** power, below(power), 2 ** power * 1.5].forEach((value) => {
        const shifted = value * 2 ** -scaleExponent([value]);
        assert.ok(shifted >= 1 && shifted < 2, `${value}`);
      });
    });
    assert.equal(scaleExponent([7.999999999999999]), 2);
    assert.equal(scaleExponent([0.9999999999999999]), -1);
  });

  it("halves the exponent, rounding down, for MCHOLESKY's even shift", () => {
    assert.equal(halfScaleExponent([3, 1]), 0);
    assert.equal(halfScaleExponent([8]), 1);
    assert.equal(halfScaleExponent([1e308]), 511);
    assert.equal(halfScaleExponent([0.3]), -1);
    assert.equal(halfScaleExponent([4e-318]), -528);
  });
});

const randomEntry = (random: Random): number => (random() < 0.15 ? 0 : (random() - 0.5) * 2 ** Math.floor(random() * 40 - 20));

const randomMatrix = (random: Random, rows: number, columns: number): Matrix =>
  Array.from({ length: rows }, () => Array.from({ length: columns }, () => randomEntry(random)));

const randomShift = (random: Random): number => Math.floor((random() * 2 - 1) * LARGEST_SHIFT);

const shiftedBy = (matrix: Matrix, exponent: (row: number, col: number) => number): Matrix =>
  matrix.map((row, r) => row.map((value, c) => timesPowerOfTwo(value, exponent(r, c))));

const exactlyShiftedBy = (matrix: Matrix, exponent: (row: number, col: number) => number): Matrix =>
  matrix.map((row, r) => row.map((value, c) => exactlyTimesPowerOfTwo(value, exponent(r, c))));

/** `answer` shifted entry by entry: #NUM! when an entry passes the largest number, null when one falls
 *  below the smallest normal number (rounded there, so not comparable digit for digit). */
function expectedShift(answer: Matrix | SpreadsheetError, exponent: (row: number, col: number) => number): Matrix | string | null {
  if (isSpreadsheetErrorValue(answer)) return answer.code;
  const shifted = exactlyShiftedBy(answer, exponent);
  if (!shifted.flat().every(Number.isFinite)) return NUM_ERROR;
  return shifted.flat().every(isNormalOrZero) ? shifted : null;
}

/** The answer as written, an error as its code. */
const shown = (answer: Matrix | number | SpreadsheetError): Matrix | number | string => (isSpreadsheetErrorValue(answer) ? answer.code : answer);

/** MDETERM(D·A) against det D · MDETERM(A), the latter rounded once: equal digit for digit while
 *  MDETERM(A) is normal, since row shifts leave the elimination unchanged. */
function assertDeterminantShifts(a: Matrix, shifts: readonly number[], label: string): void {
  const det = determinant(a);
  if (typeof det === "number" && !isNormalOrZero(det)) return;
  const total = shifts.reduce((sum, shift) => sum + shift, 0);
  const scaledDet = typeof det === "number" ? exactlyTimesPowerOfTwo(det, total) : det;
  const expected = typeof scaledDet === "number" && !Number.isFinite(scaledDet) ? NUM_ERROR : shown(scaledDet);
  assert.deepEqual(shown(determinant(shiftedBy(a, (r) => shifts[r] ?? 0))), expected, label);
}

describe("answers shifted back into the subnormal numbers, rounded once", () => {
  it("rounds det D · MDETERM(A) once, as MDETERM(D·A) does (seed 310859)", () => {
    const a = [
      [0, 0, -0.00046193464140742435],
      [-6.454098422080278, 0.0000850822202096424, -0.00010320064166080556],
      [0.0005396478750299138, -0.0000777783491230366, 1.5322398357093334],
    ];
    const shiftedA = shiftedBy(a, (r) => [-79, -106, -817][r] ?? 0);
    assertDeterminantShifts(a, [-79, -106, -817], "seed 310859");
    assert.equal(determinant(shiftedA), -1094951291231115 * Number.MIN_VALUE);
    // The exact det(D·A) rounds to the neighbour: MDETERM(A) is itself a rounding off the exact det(A).
    assert.equal(roundedToDouble(exactDeterminant(shiftedA)), -1094951291231114 * Number.MIN_VALUE);
  });

  it("MINVERSE(D·A) = MINVERSE(A)·D⁻¹ with an entry of it subnormal", () => {
    const a = [
      [-14726.815895080566, 0.00022851233131859772],
      [0, 1.5545582175254822],
    ];
    const shifts = [1005, 1001];
    const base = inverse(a);
    if (isSpreadsheetErrorValue(base)) return assert.fail(base.code);
    const expected = exactlyShiftedBy(base, (_, c) => -(shifts[c] ?? 0));
    assert.deepEqual(inverse(shiftedBy(a, (r) => shifts[r] ?? 0)), expected);
    assert.ok(Math.abs(expected[0]?.[1] ?? 0) < SMALLEST_NORMAL);
  });
});

/** MSOLVE(2^k·A, 2^m·B) against 2^(m−k)·MSOLVE(A, B), the latter shifted exactly. */
function assertSolveShifts({ a, b, k, m }: { a: Matrix; b: Matrix; k: number; m: number }): void {
  const expected = expectedShift(solveSystem(a, b), () => m - k);
  const answer = solveSystem(
    shiftedBy(a, () => k),
    shiftedBy(b, () => m),
  );
  assert.deepEqual(shown(answer), expected);
}

describe("MSOLVE answers B shifted far from A as B, shifted", () => {
  it("answers a solution near the largest number, not #NUM! (seed 62)", () => {
    const system = {
      a: [
        [-16433.38330078125, 0.000013825138921674807, 0],
        [0, 1091.706729888916, 1743.3645486831665],
        [-14912.578796386719, -0.001486937366280472, -0.000040297224558116795],
      ],
      b: [
        [-9.205894486719046e-7, 260.5462484359741],
        [22624.254913330078, -0.2582933893427253],
        [0, 140.64066123962402],
      ],
      k: -767,
      m: 241,
    };
    assertSolveShifts(system);
    assert.ok(
      !isSpreadsheetErrorValue(
        solveSystem(
          shiftedBy(system.a, () => system.k),
          shiftedBy(system.b, () => system.m),
        ),
      ),
    );
  });

  it("keeps the last digits of a solution near the smallest normal number (seed 112)", () => {
    assertSolveShifts({
      a: [
        [Number("22600.538696289062"), -0.0000012487061624710805, 0.000007158228413572942, -0.0006776685459044529],
        [-30469.386596679688, 0, -0.0000014011723417084454, 0.0008924708490667399],
        [3.4460599422454834, -0.0000020268663849520863, -2.6083557536082935e-10, 119188.84716796875],
        [0, -0.000005394368617572809, -0.00861023084144108, 0],
      ],
      b: [
        [0.0002601881581085763, 11.73540210723877],
        [-0.0000905626078520072, 0.000970981676800875],
        [1.7995683904737234, 1.5222308302753618e-7],
        [0, 0],
      ],
      k: 142,
      m: -851,
    });
  });
});

const baseSeed = Number(process.env["EQUILIBRATION_SEED"] ?? Date.now() % 1_000_000);

describe(`answers shift with the matrix, digit for digit (seed ${baseSeed})`, () => {
  it("MINVERSE(D·A) = MINVERSE(A)·D⁻¹ and MDETERM(D·A) = det D · MDETERM(A) for D a diagonal of powers of two", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const size = 1 + Math.floor(random() * MAX_SIDE);
      const a = randomMatrix(random, size, size);
      const shifts = Array.from({ length: size }, () => randomShift(random));
      const label = `seed ${baseSeed}: ${JSON.stringify({ a, shifts })}`;
      const shiftedA = shiftedBy(a, (r) => shifts[r] ?? 0);
      const expected = expectedShift(inverse(a), (_, c) => -(shifts[c] ?? 0));
      if (expected !== null) assert.deepEqual(shown(inverse(shiftedA)), expected, label);
      assertDeterminantShifts(a, shifts, label);
    });
  });

  it("MCHOLESKY(4^k·A) = 2^k·MCHOLESKY(A)", () => {
    const random = seededRandom(baseSeed + 2);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const size = 1 + Math.floor(random() * MAX_SIDE);
      const b = randomMatrix(random, size, size);
      const a = b.map((row, i) => b.map((other, j) => row.reduce((sum, value, k) => sum + value * (other[k] ?? 0), i === j ? size : 0)));
      const k = Math.floor(randomShift(random) / 2);
      const expected = expectedShift(cholesky(a), () => k);
      if (expected !== null) assert.deepEqual(shown(cholesky(shiftedBy(a, () => 2 * k))), expected, `seed ${baseSeed}: ${JSON.stringify({ a, k })}`);
    });
  });

  it("MSOLVE(2^k·A, 2^m·B) = 2^(m−k)·MSOLVE(A, B)", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const size = 1 + Math.floor(random() * MAX_SIDE);
      const [a, b] = [randomMatrix(random, size, size), randomMatrix(random, size, 1 + Math.floor(random() * 2))];
      const [k, m] = [randomShift(random), randomShift(random)];
      const expected = expectedShift(solveSystem(a, b), () => m - k);
      const answer = solveSystem(
        shiftedBy(a, () => k),
        shiftedBy(b, () => m),
      );
      if (expected !== null) assert.deepEqual(shown(answer), expected, `seed ${baseSeed}: ${JSON.stringify({ a, b, k, m })}`);
    });
  });
});

/** Shifts of `size` rows that add up to `total`, the remainder on the first row. */
const shiftsAddingTo = (total: number, size: number): number[] =>
  Array.from({ length: size }, (_, row) => Math.floor(total / size) + (row === 0 ? total - size * Math.floor(total / size) : 0));

/** A matrix with a normal MDETERM and the row shifts that bring it near the subnormal numbers, or null. */
function subnormalDeterminantCase(random: Random): { a: Matrix; shifts: number[]; det: number } | null {
  const size = 1 + Math.floor(random() * EXACT_MAX_SIDE);
  const a = randomMatrix(random, size, size);
  const det = determinant(a);
  if (typeof det !== "number" || det === 0 || !isNormalOrZero(det)) return null;
  const total = Math.round(SUBNORMAL_AIM - Math.log2(Math.abs(det)) + (random() - 0.5) * AIM_SPREAD);
  const shifts = shiftsAddingTo(total, size);
  const shiftedExactly = a.every((row, r) => row.every((value) => value === 0 || isNormal(timesPowerOfTwo(value, shifts[r] ?? 0))));
  return shiftedExactly ? { a, shifts, det } : null;
}

describe(`MDETERM in the subnormal numbers against the exact determinant (seed ${baseSeed})`, () => {
  it("is det D · MDETERM(A) rounded once, and no further from the exact det(D·A) than that rounding allows", () => {
    const random = seededRandom(baseSeed + 3);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const generated = subnormalDeterminantCase(random);
      if (generated === null) return;
      const { a, shifts, det } = generated;
      const total = shifts.reduce((sumSoFar, shift) => sumSoFar + shift, 0);
      const shiftedA = shiftedBy(a, (r) => shifts[r] ?? 0);
      const answer = determinant(shiftedA);
      const label = `seed ${baseSeed}: ${JSON.stringify({ a, shifts })}`;
      assert.equal(answer, exactlyTimesPowerOfTwo(det, total), label);
      if (typeof answer !== "number") return assert.fail(label);
      const exactShifted = exactDeterminant(shiftedA);
      const shiftedError = distance({ ...dyadicOf(det), power: dyadicOf(det).power + total }, exactShifted);
      assert.ok(atMost(distance(dyadicOf(answer), exactShifted), exactSum(shiftedError, HALF_SMALLEST)), label);
    });
  });
});
