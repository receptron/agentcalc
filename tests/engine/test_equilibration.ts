// The power-of-two equilibration MINVERSE, MDETERM and MSOLVE eliminate on (and MCHOLESKY's even shift):
// its shifts on ordinary and extreme matrices, and, over generated matrices, that the four answer a matrix
// shifted by powers of two exactly as they answer the matrix, shifted back, digit for digit. Generated cases print their seed;
// rerun one with EQUILIBRATION_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { seededRandom, type Random } from "./seededRandom.ts";
import { balancedRightSide, determinantShift, equilibrated, halfScaleExponent, inverseShift, scaleExponent } from "../../src/engine/functions/equilibration.ts";
import { determinant, inverse, type Matrix } from "../../src/engine/functions/matrix-math.ts";
import { cholesky, solveSystem } from "../../src/engine/functions/linear-algebra-math.ts";
import { timesPowerOfTwo } from "../../src/engine/functions/scaledNumber.ts";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";

const NUM_ERROR = "#NUM!";
const SMALLEST_NORMAL = 2 ** -1022;
const GENERATED_CASES = 300;
const MAX_SIDE = 7;
// Shifts that keep every entry, inverse entry and pivot of the generated matrices normal.
const LARGEST_SHIFT = 900;

const shiftedRows = (matrix: Matrix, exponents: readonly number[]): Matrix =>
  matrix.map((row, index) => row.map((value) => timesPowerOfTwo(value, -(exponents[index] ?? 0))));

const largestOf = (row: readonly number[]): number => row.reduce((largest, value) => Math.max(largest, Math.abs(value)), 0);

const isNormalOrZero = (value: number): boolean => value === 0 || (Math.abs(value) >= SMALLEST_NORMAL && Number.isFinite(value));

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

  it("leaves MSOLVE's B shifted only as A's rows while that stays in the range of a number", () => {
    assert.deepEqual(
      balancedRightSide(
        [
          [1, 3],
          [1, 0.5],
        ],
        [996, -997],
      ).columnExponents,
      [0, 0],
    );
    assert.deepEqual(balancedRightSide([[0], [0]], [5, 7]), { matrix: [[0], [0]], columnExponents: [0] });
  });

  it("centres a column of MSOLVE's B on 1 when shifting it as A's rows would pass the range of a number", () => {
    const { matrix, columnExponents } = balancedRightSide(
      [
        [3, 1e-300],
        [0.5, 1e-290],
      ],
      [800, 10],
    );
    assert.deepEqual(columnExponents, [0, Math.floor((Math.floor(Math.log2(1e-300)) - 800 + Math.floor(Math.log2(1e-290)) - 10) / 2)]);
    matrix.flat().forEach((value) => assert.ok(isNormalOrZero(value), String(value)));
  });

  it("answers an empty matrix as empty, and a 0 shift for all-zero values", () => {
    assert.deepEqual(equilibrated([]), { matrix: [], rowExponents: [], columnExponents: [] });
    assert.equal(scaleExponent([]), 0);
    assert.equal(scaleExponent([0, -0]), 0);
    assert.equal(scaleExponent([-3, 2]), 1);
    assert.equal(halfScaleExponent([]), 0);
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

/** `answer` shifted entry by entry: #NUM! when an entry passes the largest number, null when one falls
 *  below the smallest normal number (rounded there, so not comparable digit for digit). */
function expectedShift(answer: Matrix | SpreadsheetError, exponent: (row: number, col: number) => number): Matrix | string | null {
  if (isSpreadsheetErrorValue(answer)) return answer.code;
  const shifted = shiftedBy(answer, exponent);
  if (!shifted.flat().every(Number.isFinite)) return NUM_ERROR;
  return shifted.flat().every(isNormalOrZero) ? shifted : null;
}

/** The answer as written, an error as its code. */
const shown = (answer: Matrix | number | SpreadsheetError): Matrix | number | string => (isSpreadsheetErrorValue(answer) ? answer.code : answer);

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
      const det = determinant(a);
      const total = shifts.reduce((sum, shift) => sum + shift, 0);
      const scaledDet = typeof det === "number" ? timesPowerOfTwo(det, total) : det;
      const expectedDet = typeof scaledDet === "number" && !Number.isFinite(scaledDet) ? NUM_ERROR : shown(scaledDet);
      if (typeof det !== "number" || isNormalOrZero(det)) assert.deepEqual(shown(determinant(shiftedA)), expectedDet, label);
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
