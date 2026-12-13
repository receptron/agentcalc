// MEIG, MQR, MLU, MPINV, MLSTSQ, MPOWER and MEXP, which Excel and Google Sheets do not have. Checked against
// numpy.linalg and scipy.linalg (the fixture written by tests/tools/generate_matrix_decomposition_reference.py),
// the argument rules both ways, and generated matrices against properties that need no reference: A·v = λ·v,
// Q orthonormal with Q·R = A, P·L·U = A, the Penrose conditions, Aᵐ·Aⁿ = Aᵐ⁺ⁿ and e^A·e^−A = I. Generated
// cases print their seed; rerun one with MATRIX_DECOMPOSITION_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { complexOf } from "./complexAnswer.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import { luFactorization, qrFactorization } from "../../src/engine/functions/factorization-math.ts";
import { generalEigen, generalEigenvalues } from "../../src/engine/functions/general-eigen-math.ts";
import { identity, multiply, type Matrix } from "../../src/engine/functions/matrix-math.ts";
import { matrixExponential, matrixPower } from "../../src/engine/functions/matrix-function-math.ts";
import { leastSquares, minimumNormSolution, pseudoInverse } from "../../src/engine/functions/pseudo-inverse-math.ts";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";

const NUM_ERROR = "#NUM!";
const NA_ERROR = "#N/A";
const VALUE_ERROR = "#VALUE!";
const GENERATED_CASES = 200;
const MAX_SIZE = 6;
// Rounding allowed against a case's own scale, as a multiple of ε, in the generated properties.
const ROUNDING = 4096;
// numpy's pinv default, which minimumNormSolution shares.
const PINV_RCOND = 1e-15;

interface ReferenceCase {
  formula: string;
  expected: ([number, number] | null)[][];
  tolerance: number;
}

/** A fixture case: rows of [real, imaginary] cells (null where #N/A pads), each row an array. */
function isReferenceCase(value: unknown): value is ReferenceCase {
  if (typeof value !== "object" || value === null) return false;
  const rows: unknown = Reflect.get(value, "expected");
  const typed = typeof Reflect.get(value, "formula") === "string" && typeof Reflect.get(value, "tolerance") === "number";
  return typed && Array.isArray(rows) && rows.every((row) => Array.isArray(row));
}

function checkCell(formula: string, cell: CellValue, expected: [number, number] | null, tolerance: number): void {
  if (expected === null) {
    assert.equal(cell, NA_ERROR, formula);
    return;
  }
  const value = complexOf(cell);
  const off = Math.hypot(value.re - expected[0], value.im - expected[1]);
  assert.ok(off <= tolerance, `${formula}: ${JSON.stringify(value)} is off ${JSON.stringify(expected)} by ${off}, allowed ${tolerance}`);
}

describe("against numpy.linalg and scipy.linalg", () => {
  it("answers every case of the fixture", () => {
    referenceCases("matrix-decomposition-reference.json", isReferenceCase).forEach(({ formula, expected, tolerance }) => {
      const answer = spilledBeside(formula, [[0]]);
      assert.deepEqual(
        answer.map((row) => row.length),
        expected.map((row) => row.length),
        `${formula}: ${JSON.stringify(answer)}`,
      );
      answer.forEach((row, i) => row.forEach((cell, j) => checkCell(formula, cell, expected[i]?.[j] ?? null, tolerance)));
    });
  });
});

describe("the layout", () => {
  it("writes MEIG's values in the first row and each vector in the column below its value, complex ones as IM text", () => {
    assert.deepEqual(spilledBeside('=MEIG({0,1;-1,0},"values")', [[0]]), [["-i", "i"]]);
    assert.deepEqual(spilledBeside("=MEIG({2,0;0,1})", [[0]]), [
      [1, 2],
      [0, 1],
      [1, 0],
    ]);
    assert.deepEqual(spilledBeside('=MEIG({2,0;0,1},"VECTORS")', [[0]]), [
      [0, 1],
      [1, 0],
    ]);
  });

  it("stacks the parts of MQR and MLU as VSTACK does, and answers one part on its own", () => {
    assert.deepEqual(spilledBeside('=MLU({1,2,3;4,5,6},"p")', [[0]]), [
      [0, 1],
      [1, 0],
    ]);
    assert.deepEqual(spilledBeside("=MLU({1,2,3;4,5,6})", [[0]]), [
      [0, 1, NA_ERROR],
      [1, 0, NA_ERROR],
      [1, 0, NA_ERROR],
      [0.25, 1, NA_ERROR],
      [4, 5, 6],
      [0, 0.75, 1.5],
    ]);
    assert.deepEqual(spilledBeside('=MQR({3;4},"R")', [[0]]), [[-5]]);
    // numpy 2.5.2: qr([[3],[4]]) is Q = [[-0.6],[-0.8]], R = [[-5]]; Q here is within an ulp of it.
    assert.deepEqual(spilledBeside("=ROUND(MQR({3;4}),12)", [[0]]), [[-0.6], [-0.8], [-5]]);
  });

  it("answers MLSTSQ's x with its rank below, MPOWER's 0th power as the identity", () => {
    assert.deepEqual(spilledBeside("=MLSTSQ({1,0;0,1;0,0},{1,2;3,4;5,6})", [[0]]), [
      [1, 2],
      [3, 4],
      [2, NA_ERROR],
    ]);
    assert.deepEqual(spilledBeside("=MPOWER({1,2;3,4},0)", [[0]]), [
      [1, 0],
      [0, 1],
    ]);
    assert.deepEqual(spilledBeside("=MPOWER({1,1;1,0},10)", [[0]]), [
      [89, 55],
      [55, 34],
    ]);
  });
});

describe("the argument rules", () => {
  it("refuses a matrix that is not square where one must be, B of another height, and another part", () => {
    [
      "=MEIG({1,2,3})",
      "=MPOWER({1,2,3},2)",
      "=MEXP({1,2;3,4;5,6})",
      "=MLSTSQ({1,2;3,4},{1;2;3})",
      '=MEIG({1,2;3,4},"x")',
      '=MQR({1,2;3,4},"L")',
      '=MLU({1,2;3,4},"Q")',
    ].forEach((formula) => assert.equal(formulaValue(formula), VALUE_ERROR, formula));
  });

  it("answers #NUM! for n not whole, a singular matrix to a negative power, rcond below 0 and overflow", () => {
    [
      "=MPOWER({1,2;3,4},1.5)",
      "=MPOWER({1,2;2,4},-1)",
      "=MPINV({1,2;3,4},-1)",
      "=MLSTSQ({1,2;3,4},{1;2},-1)",
      "=MEXP({1000})",
      "=MPOWER({1E200,0;0,1},2)",
      "=MEIG({1E308,1E308;1E308,1E308})",
    ].forEach((formula) => assert.equal(formulaValue(formula), NUM_ERROR, formula));
  });

  it("reads a matrix as MINVERSE reads one: a blank or text #VALUE!, an error cell that error", () => {
    assert.deepEqual(
      spilledBeside("=MEIG(A1:B2)", [
        [1, ""],
        [3, 4],
      ]),
      [[VALUE_ERROR]],
    );
    assert.equal(formulaValue('=MQR({1,"a";3,4})'), VALUE_ERROR);
    assert.equal(formulaValue("=MLU({1,2;3,4}/0)"), "#DIV/0!");
  });
});

describe("QR at the ends of the number range", () => {
  it("rescales a subnormal column as LAPACK's larfg does, and answers #NUM! where numpy's Q overflows", () => {
    // numpy 2.5.2: qr([[1e-320],[1e-320]]) has Q = [[-0.70710678],[-0.70710678]], R = [[-1.414e-320]];
    // qr([[1e308],[1e308]]) has Q = [[-inf],[nan]], R = [[-1.41421356e+308]].
    assert.deepEqual(spilledBeside("=MQR({1E-320;1E-320})", [[0]]), [[-0.7071067811865475], [-0.7071067811865475], [-1.414e-320]]);
    assert.deepEqual(spilledBeside("=MQR({1E308;1E308})", [[0]]), [[NUM_ERROR], [NUM_ERROR], [-1.4142135623730951e308]]);
  });
});

describe("the general eigenvectors", () => {
  it("answers numpy's vectors of a defective matrix: the repeated value's vector twice", () => {
    // numpy 2.5.2: eig([[1,1],[0,1]]) has values 1, 1 and vectors [1,0] and [-1, 2.2e-16] (nearly parallel).
    const eigen = generalEigen([
      [1, 1],
      [0, 1],
    ]);
    assert.ok(!isSpreadsheetErrorValue(eigen));
    assert.deepEqual(eigen.values, [
      { re: 1, im: 0 },
      { re: 1, im: 0 },
    ]);
    eigen.values.forEach((_, column) => {
      const v = eigen.vectors.map((row) => row[column] ?? { re: 0, im: 0 });
      assert.ok(Math.abs(Math.abs(v[0]?.re ?? 0) - 1) < 1e-12 && Math.abs(v[1]?.re ?? 1) < 1e-12, JSON.stringify(v));
    });
  });

  it("keeps the eigenvalues MEIG answers equal to those POLYROOTS reads", () => {
    const matrix = [
      [0, 1.5, 1.2],
      [0.6, 0, 0],
      [0, 0.8, 0],
    ];
    const eigen = generalEigen(matrix);
    assert.ok(!isSpreadsheetErrorValue(eigen));
    assert.deepEqual(eigen.values, generalEigenvalues(matrix));
  });
});

const sizeOf = (random: Random): number => 1 + Math.floor(random() * MAX_SIZE);

const randomMatrix = (random: Random, rows: number, cols: number): Matrix =>
  Array.from({ length: rows }, () => Array.from({ length: cols }, () => Math.round((random() * 2 - 1) * 1000) / 100));

const product = (left: Matrix, right: Matrix): Matrix => {
  const answer = multiply(left, right);
  assert.ok(!isSpreadsheetErrorValue(answer));
  return answer;
};

const largest = (matrix: Matrix): number => Math.max(1, ...matrix.flat().map(Math.abs));

function assertClose(label: string, actual: Matrix, expected: Matrix, tolerance: number): void {
  expected.forEach((row, i) =>
    row.forEach((value, j) => {
      const off = Math.abs((actual[i]?.[j] ?? Number.NaN) - value);
      assert.ok(off <= tolerance, `${label} [${i}][${j}]: ${actual[i]?.[j]} vs ${value}, off by ${off}, allowed ${tolerance}`);
    }),
  );
}

const answered = <T>(label: string, value: T | SpreadsheetError): T => {
  assert.ok(!isSpreadsheetErrorValue(value), `${label}: ${String(value)}`);
  return value;
};

function checkEigen(random: Random, label: string): void {
  const size = sizeOf(random);
  const a = randomMatrix(random, size, size);
  const { values, vectors } = answered(label, generalEigen(a));
  assert.deepEqual(values, generalEigenvalues(a), `${label}: MEIG's values are POLYROOTS' eigenvalues to the bit`);
  const scale = ROUNDING * Number.EPSILON * largest(a) * a.length;
  values.forEach((value, j) => {
    const v = vectors.map((row) => row[j] ?? { re: 0, im: 0 });
    assert.ok(Math.abs(Math.hypot(...v.flatMap(({ re, im }) => [re, im])) - 1) <= scale, `${label}: unit length`);
    a.forEach((row, i) => {
      const re = row.reduce((sum, x, k) => sum + x * (v[k]?.re ?? 0), 0) - (value.re * (v[i]?.re ?? 0) - value.im * (v[i]?.im ?? 0));
      const im = row.reduce((sum, x, k) => sum + x * (v[k]?.im ?? 0), 0) - (value.re * (v[i]?.im ?? 0) + value.im * (v[i]?.re ?? 0));
      assert.ok(Math.hypot(re, im) <= scale, `${label}: A·v = λ·v at ${i} of vector ${j}, off by ${Math.hypot(re, im)}`);
    });
  });
}

function checkFactorizations(random: Random, label: string): void {
  const [rows, cols] = [sizeOf(random), sizeOf(random)];
  const a = randomMatrix(random, rows, cols);
  const scale = ROUNDING * Number.EPSILON * largest(a) * Math.max(rows, cols);
  const { q, r } = qrFactorization(a);
  assertClose(`${label} QR`, product(q, r), a, scale);
  assertClose(`${label} QᵀQ`, product(q[0]?.map((_, j) => q.map((row) => row[j] ?? 0)) ?? [], q), identity(Math.min(rows, cols)), scale);
  const { p, l, u } = luFactorization(a);
  assertClose(`${label} PLU`, product(product(p, l), u), a, scale);
  assert.ok(
    l.every((row) => row.every((value) => Math.abs(value) <= 1)),
    `${label}: |L| ≤ 1`,
  );
  assert.ok(
    u.every((row, i) => row.every((value, j) => j >= i || value === 0)) && r.every((row, i) => row.every((value, j) => j >= i || value === 0)),
    `${label}: U and R upper`,
  );
}

function checkPseudoInverse(random: Random, label: string): void {
  const a = randomMatrix(random, sizeOf(random), sizeOf(random));
  const plus = answered(label, pseudoInverse(a));
  const scale = ROUNDING * Number.EPSILON * largest(a) * largest(plus) * largest(a) * MAX_SIZE;
  assertClose(`${label} A·A⁺·A`, product(product(a, plus), a), a, scale);
  const ys = a.map(() => Math.round(random() * 100));
  const solved = answered(
    label,
    leastSquares(
      a,
      ys.map((y) => [y]),
      PINV_RCOND,
    ),
  );
  // One SVD solve serves both, so MLSTSQ at statsmodels' rcond answers OLS's minimum-norm solution to the bit.
  assert.deepEqual(
    solved.x,
    answered(label, minimumNormSolution(a, ys)).map((x) => [x]),
    `${label}: lstsq is pinv·y`,
  );
}

function checkMatrixFunctions(random: Random, label: string): void {
  const size = sizeOf(random);
  const a = randomMatrix(random, size, size).map((row) => row.map((value) => Math.round(value / 4)));
  const [m, n] = [1 + Math.floor(random() * 4), 1 + Math.floor(random() * 4)];
  const power = (k: number): Matrix => answered(label, matrixPower(a, k));
  assert.deepEqual(product(power(m), power(n)), power(m + n), `${label}: Aᵐ·Aⁿ = Aᵐ⁺ⁿ`);
  const small = a.map((row) => row.map((value) => value / 8));
  const grown = answered(label, matrixExponential(small));
  const shrunk = answered(label, matrixExponential(small.map((row) => row.map((value) => -value))));
  assertClose(`${label} e^A·e^−A`, product(grown, shrunk), identity(size), ROUNDING * Number.EPSILON * largest(grown) * largest(shrunk) * size);
}

const CHECKS = [checkEigen, checkFactorizations, checkPseudoInverse, checkMatrixFunctions];

const firstSeed = Number(process.env["MATRIX_DECOMPOSITION_SEED"] ?? Date.now() % 1_000_000);

describe(`generated matrices (seed ${firstSeed}; rerun with MATRIX_DECOMPOSITION_SEED)`, () => {
  console.log(`matrix decomposition seed ${firstSeed}`);
  CHECKS.forEach((check) => {
    it(`${check.name} holds for ${GENERATED_CASES} matrices`, () => {
      Array.from({ length: GENERATED_CASES }, (_, offset) => firstSeed + offset).forEach((seed) => check(seededRandom(seed), `seed ${seed}`));
    });
  });
});
