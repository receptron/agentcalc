// MSOLVE, MEIGEN, MSVD, MCHOLESKY, MRANK, MTRACE and MNORM, which Excel and Google Sheets do not have.
// Checked against numpy.linalg (the fixture written by tests/tools/generate_linear_algebra_reference.py),
// the argument rules both ways, and generated matrices against properties that need no reference:
// A·X = B, A·v = λv with V orthonormal, U·S·Vᵀ = A with U and V orthonormal, L·Lᵀ = A, the rank of a
// product of rank r, the norms from the singular values and the trace as the sum of the eigenvalues.
// Generated cases print their seed; rerun one with LINEAR_ALGEBRA_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import { multiply, type Matrix } from "../../src/engine/functions/matrix-math.ts";
import { cholesky, needsRotation, solveSystem, trace, transpose } from "../../src/engine/functions/linear-algebra-math.ts";
import { symmetricEigen } from "../../src/engine/functions/eigen-math.ts";
import { sweepUntilSettled, type SweepWork } from "../../src/engine/functions/jacobiSweeps.ts";
import { singularValueDecomposition } from "../../src/engine/functions/svd-math.ts";
import { matrixNorm, matrixRank } from "../../src/engine/functions/matrix-norm-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";

// Rounding allowed against the size of the matrix, for the sizes generated here.
const PROPERTY_TOLERANCE = 1e-11;
const GENERATED_CASES = 120;
const MAX_SIDE = 8;
const SIGN_TIE = 1e-9;
// A rank decided with a gap this wide relative to the largest singular value cannot depend on rounding.
const RANK_TOLERANCE = 1e-8;
const LARGE_SIDE = 100;
// The sweeps a Jacobi decomposition may run before it answers #NUM!, owned here so moving the source's either way fails.
const SWEEP_BOUND = 100;
// Jacobi converges quadratically, so a random LARGE_SIDE matrix settles within a few sweeps.
const LARGE_SIDE_SWEEPS = 15;
const NUM_ERROR = "#NUM!";
const VALUE_ERROR = "#VALUE!";

interface ReferenceCase {
  formula: string;
  rows: number[][];
  expected: number[][] | string;
  tolerance: number;
}

const isReferenceCase = (value: unknown): value is ReferenceCase =>
  typeof value === "object" &&
  value !== null &&
  typeof Reflect.get(value, "formula") === "string" &&
  typeof Reflect.get(value, "tolerance") === "number" &&
  Array.isArray(Reflect.get(value, "rows"));

const matrixOf = (value: unknown): Matrix => {
  assert.ok(!isSpreadsheetErrorValue(value) && typeof value === "object", `a matrix, not ${String(value)}`);
  assert.ok(Array.isArray(value));
  return value.map((row: unknown) => {
    assert.ok(Array.isArray(row));
    return row.map((cell: unknown) => {
      assert.equal(typeof cell, "number");
      return Number(cell);
    });
  });
};

const largestDifference = (left: Matrix, right: Matrix): number => {
  assert.equal(left.length, right.length, "the same height");
  return left.reduce((largest, row, r) => {
    assert.equal(row.length, right[r]?.length, "the same width");
    return row.reduce((rowLargest, value, c) => Math.max(rowLargest, Math.abs(value - (right[r]?.[c] ?? 0))), largest);
  }, 0);
};

const largestEntry = (matrix: Matrix): number => matrix.flat().reduce((largest, value) => Math.max(largest, Math.abs(value)), 0);

const assertClose = (actual: Matrix, expected: Matrix, tolerance: number, where: string): void => {
  const difference = largestDifference(actual, expected);
  assert.ok(difference <= tolerance, `${where}: off by ${difference}, allowed ${tolerance}`);
};

const answerOf = (spilled: CellValue[][]): CellValue[][] | CellValue => (spilled.length === 1 && spilled[0]?.length === 1 ? spilled[0]?.[0] : spilled);

describe("against numpy.linalg", () => {
  it("answers every case of the fixture", () => {
    referenceCases("linear-algebra-reference.json", isReferenceCase).forEach(({ formula, rows, expected, tolerance }) => {
      const answer = answerOf(spilledBeside(formula, rows));
      const where = `${formula} ${JSON.stringify(rows)}`;
      if (typeof expected === "string") assert.equal(answer, expected, where);
      else assertClose(typeof answer === "number" ? [[answer]] : matrixOf(answer), expected, tolerance, where);
    });
  });
});

describe("the arguments", () => {
  it("refuses a cell that is not a number, and answers an error cell", () => {
    assert.deepEqual(
      spilledBeside("=MSOLVE(A1:B2,C1:C2)", [
        [1, "x", 1],
        [0, 1, 2],
      ]),
      [[VALUE_ERROR]],
    );
    assert.deepEqual(
      spilledBeside("=MTRACE(A1:B2)", [
        [1, true],
        [0, 1],
      ]),
      [[VALUE_ERROR]],
    );
    assert.equal(formulaValue("=MEIGEN({1,#N/A;#N/A,1})"), "#N/A");
    assert.equal(formulaValue("=MNORM(B1:C2)"), VALUE_ERROR);
  });

  it("refuses a matrix that is not square where one is needed, or a right side of another height", () => {
    ["=MSOLVE({1,2,3;4,5,6},{1;2})", "=MSOLVE({1,2;3,4},{1;2;3})", "=MEIGEN({1,2})", "=MCHOLESKY({1,2})", "=MTRACE({1,2,3;4,5,6})"].forEach((formula) =>
      assert.equal(formulaValue(formula), VALUE_ERROR, formula),
    );
  });

  it("refuses a matrix that is not symmetric for MEIGEN and MCHOLESKY, within a share of its largest entry", () => {
    assert.equal(formulaValue("=MEIGEN({1,2;3,4})"), VALUE_ERROR);
    assert.equal(formulaValue("=MCHOLESKY({4,1;1.001,3})"), VALUE_ERROR);
    assert.deepEqual(
      spilledBeside('=MEIGEN(A1:B2,"values")', [
        [2, 1],
        [1 + 1e-12, 3],
      ])[0]?.length,
      2,
    );
  });

  it("answers #NUM! for a singular system and a matrix that is not positive definite", () => {
    assert.equal(formulaValue("=MSOLVE({1,2;2,4},{1;2})"), NUM_ERROR);
    assert.equal(formulaValue("=MCHOLESKY({1,2;2,1})"), NUM_ERROR);
    assert.equal(formulaValue("=MCHOLESKY({0})"), NUM_ERROR);
  });
});

describe("the arguments", () => {
  it("reads part, ord and tol, and refuses anything else", () => {
    assert.ok(Math.abs(Number(formulaValue('=MEIGEN({2,1;1,3},"Values")')) - 1.381966011250105) <= PROPERTY_TOLERANCE);
    assert.ok(Math.abs(Number(formulaValue('=MSVD({3,1;1,3},"u")')) - Math.SQRT1_2) <= PROPERTY_TOLERANCE);
    assert.equal(formulaValue('=MNORM({1,-5,3},"INF")'), 5);
    assert.equal(formulaValue('=MNORM({1,-5,3},"-inf")'), 1);
    assert.equal(formulaValue("=MRANK({1,2;2,4.000001},0.01)"), 1);
    [
      '=MEIGEN({1},"U")',
      '=MSVD({1},"vectors")',
      '=MNORM({1,2;3,4},"max")',
      '=MNORM({1,2;3,4},"constructor")',
      "=MNORM({1,2;3,4},3)",
      "=MNORM({1,2;3,4},TRUE)",
    ].forEach((formula) => assert.equal(formulaValue(formula), VALUE_ERROR, formula));
    assert.equal(formulaValue("=MRANK({1,2;3,4},-1)"), NUM_ERROR);
    assert.equal(formulaValue('=MRANK({1,2;3,4},"a")'), VALUE_ERROR);
  });

  it("reads a single row and a single column alike as a vector for a number ord", () => {
    [1, 2, 3, 0, -1, 0.5].forEach((ord) => assert.equal(formulaValue(`=MNORM({3,-4,0},${ord})`), formulaValue(`=MNORM({3;-4;0},${ord})`), String(ord)));
    assert.equal(formulaValue("=MNORM({3,-4,0},0)"), 2);
    assert.equal(formulaValue("=MNORM({3,-4,1},-1)"), 1 / (1 / 3 + 1 / 4 + 1));
  });

  it("answers a 1×1 matrix as numpy does", () => {
    assert.deepEqual(spilledBeside("=MEIGEN(A1)", [[-2]]), [[-2], [1]]);
    assert.deepEqual(spilledBeside("=MSVD(A1)", [[-2]]), [[2], [1], [-1]]);
    assert.deepEqual(spilledBeside("=MSVD(A1)", [[0]]), [[0], [1], [1]]);
    assert.equal(formulaValue("=MCHOLESKY({9})"), 3);
    assert.equal(formulaValue("=MRANK({0})"), 0);
    assert.equal(formulaValue("=MTRACE({-4})"), -4);
  });

  it("answers #NUM! past the largest number, and works a huge or tiny matrix beside its largest entry", () => {
    assert.equal(formulaValue("=MTRACE({1E308,0;0,1E308})"), NUM_ERROR);
    assert.deepEqual(spilledBeside("=MSOLVE({1E308,1E308;1E308,-1E308},{1E308;0})", [[0]]), [[0.5], [0.5]]);
    assert.deepEqual(spilledBeside("=MSOLVE({1E-300,0;0,1E-300},{1E300;1})", [[0]]), [[NUM_ERROR]]);
    assert.deepEqual(spilledBeside("=MSOLVE({1E-300,0;0,2E-300},{1E-300;1E-300})", [[0]]), [[1], [0.5]]);
    assert.deepEqual(spilledBeside("=MSOLVE({1E308,0;0,1E-308},{1E308;1E-308})", [[0]]), [[1], [1]]);
    assert.equal(formulaValue("=MRANK({1E308,0;0,1})"), 1);
    assert.equal(formulaValue("=MRANK({1E308,0;0,1E300})"), 2);
    assert.equal(formulaValue("=MRANK({1E308,0;0,1E-300})"), 1);
    assert.equal(formulaValue('=MEIGEN({1E300,0;0,2E300},"values")'), 1e300);
    assert.equal(formulaValue('=MSVD({3E-300,0;0,4E-300},"values")'), 4e-300);
    assert.ok(Math.abs(Number(formulaValue("=MNORM({3E200,4E200})")) / 5e200 - 1) <= PROPERTY_TOLERANCE);
  });
});

// A cross term one rounding of the diagonal pair it was measured beside, as an SVD sweep left it.
const SETTLED_PAIR = { first: 0.2588, second: 0.8112, cross: 1.11e-16 };
const DOT_LENGTH = 4;

describe("needsRotation", () => {
  const { first, second, cross } = SETTLED_PAIR;

  it("rotates a cross term above both its share of the diagonal pair and the floor, whatever its sign", () => {
    assert.equal(needsRotation(1, 1, 1e-3, 0, Number.EPSILON), true);
    assert.equal(needsRotation(1, 1, -1e-3, 0, Number.EPSILON), true);
    assert.equal(needsRotation(-4, 1, 1e-3, 0, Number.EPSILON), true);
    assert.equal(needsRotation(first, second, cross, 0, Number.EPSILON), true);
  });

  it("leaves one within the rounding of a dot product of its length, at or below the floor, or not a number", () => {
    assert.equal(needsRotation(first, second, cross, 0, Number.EPSILON * DOT_LENGTH), false);
    assert.equal(needsRotation(1, 1, Number.EPSILON, 0, Number.EPSILON), false);
    assert.equal(needsRotation(0, 0, 1e-20, 1e-20, Number.EPSILON), false);
    assert.equal(needsRotation(0, 1, 0, 0, Number.EPSILON), false);
    assert.equal(needsRotation(1, 1, Number.NaN, 0, Number.EPSILON), false);
  });
});

const randomMatrix = (random: Random, rows: number, columns: number): Matrix =>
  Array.from({ length: rows }, () => Array.from({ length: columns }, () => Math.round((random() * 20 - 10) * 1e6) / 1e6));

const side = (random: Random): number => 1 + Math.floor(random() * MAX_SIDE);

const product = (left: Matrix, right: Matrix): Matrix => {
  const answer = multiply(left, right);
  assert.ok(!isSpreadsheetErrorValue(answer));
  return answer;
};

const identityOf = (size: number): Matrix => Array.from({ length: size }, (_, r) => Array.from({ length: size }, (_cell, c) => (r === c ? 1 : 0)));

/** The leading component (the first within SIGN_TIE of the largest magnitude) of each column is positive. */
const assertLeadingPositive = (matrix: Matrix, where: string): void =>
  transpose(matrix).forEach((column) => {
    const largest = largestEntry([column]);
    const lead = column.find((value) => Math.abs(value) >= largest * (1 - SIGN_TIE)) ?? 0;
    assert.ok(lead >= 0, `${where}: a column leads with ${lead}`);
  });

const assertOrthonormalColumns = (matrix: Matrix, where: string): void =>
  assertClose(product(transpose(matrix), matrix), identityOf(matrix[0]?.length ?? 0), PROPERTY_TOLERANCE, `${where}: orthonormal`);

const symmetricOf = (matrix: Matrix): Matrix => matrix.map((row, r) => row.map((value, c) => (value + (matrix[c]?.[r] ?? 0)) / 2));

/** A matrix of `rank` (0 to min(m, n)) as a product, sometimes with a zero row. */
const ofRank = (random: Random, rows: number, columns: number, rank: number): Matrix =>
  rank === 0
    ? randomMatrix(random, rows, columns).map((row) => row.map(() => 0))
    : product(randomMatrix(random, rows, rank), randomMatrix(random, rank, columns));

function checkSolve(random: Random, where: string): void {
  const n = side(random);
  const a = randomMatrix(random, n, n);
  const b = randomMatrix(random, n, 1 + Math.floor(random() * 3));
  const x = solveSystem(a, b);
  assert.ok(!isSpreadsheetErrorValue(x), where);
  assertClose(product(a, x), b, PROPERTY_TOLERANCE * largestEntry(a) * largestEntry(x) * n, `${where}: A·X = B`);
}

function checkEigen(random: Random, where: string): void {
  const n = side(random);
  const lowRank = randomMatrix(random, n, Math.max(1, Math.floor(random() * n)));
  // Half are B·Bᵀ of a lower rank, whose zero eigenvalue repeats.
  const a = random() < 0.5 ? symmetricOf(randomMatrix(random, n, n)) : product(lowRank, transpose(lowRank)).map((row) => row.map((value) => value + 0));
  const eigen = symmetricEigen(a);
  assert.ok(!isSpreadsheetErrorValue(eigen), where);
  const scale = largestEntry(a) * a.length;
  assertClose(
    product(a, eigen.vectors),
    eigen.vectors.map((row) => row.map((value, c) => value * (eigen.values[c] ?? 0))),
    PROPERTY_TOLERANCE * scale,
    `${where}: A·V = V·Λ`,
  );
  assertOrthonormalColumns(eigen.vectors, where);
  assertLeadingPositive(eigen.vectors, where);
  assert.deepEqual(
    eigen.values,
    eigen.values.toSorted((left, right) => left - right),
    `${where}: ascending`,
  );
  const traced = trace(a);
  assert.ok(
    typeof traced === "number" && Math.abs(traced - eigen.values.reduce((sum, value) => sum + value, 0)) <= PROPERTY_TOLERANCE * scale,
    `${where}: trace`,
  );
}

function checkSvd(random: Random, where: string): void {
  const [rows, columns] = [side(random), side(random)];
  const rank = Math.floor(random() * (Math.min(rows, columns) + 1));
  const a = random() < 0.5 ? randomMatrix(random, rows, columns) : ofRank(random, rows, columns, rank);
  const svd = singularValueDecomposition(a);
  assert.ok(!isSpreadsheetErrorValue(svd), where);
  const scale = Math.max(largestEntry(a), 1) * Math.max(rows, columns);
  const usv = product(
    svd.u.map((row) => row.map((value, c) => value * (svd.values[c] ?? 0))),
    transpose(svd.v),
  );
  assertClose(usv, a, PROPERTY_TOLERANCE * scale, `${where}: U·S·Vᵀ = A`);
  assertOrthonormalColumns(svd.u, `${where} U`);
  assertOrthonormalColumns(svd.v, `${where} V`);
  assertLeadingPositive(svd.u, where);
  assert.ok(
    svd.values.every((value, index) => value >= 0 && value <= (svd.values[index - 1] ?? value)),
    `${where}: descending`,
  );
  checkNormsFrom(a, svd.values, scale, where);
}

function checkNormsFrom(a: Matrix, values: number[], scale: number, where: string): void {
  const near = (actual: unknown, expected: number, label: string): void =>
    assert.ok(typeof actual === "number" && Math.abs(actual - expected) <= PROPERTY_TOLERANCE * scale, `${where}: ${label} ${String(actual)} vs ${expected}`);
  near(
    matrixNorm(a, "nuc"),
    values.reduce((sum, value) => sum + value, 0),
    "nuclear",
  );
  near(matrixNorm(a, "fro"), Math.sqrt(values.reduce((sum, value) => sum + value * value, 0)), "Frobenius");
  if (a.length > 1 && (a[0]?.length ?? 0) > 1) near(matrixNorm(a, 2), values[0] ?? 0, "2-norm");
}

function checkRank(random: Random, where: string): void {
  const [rows, columns] = [side(random), side(random)];
  const rank = Math.floor(random() * (Math.min(rows, columns) + 1));
  const a = ofRank(random, rows, columns, rank);
  const largest = matrixNorm(a, "nuc");
  assert.ok(typeof largest === "number");
  assert.equal(matrixRank(a, RANK_TOLERANCE * largest), rank, `${where}: rank`);
  assert.equal(matrixRank(randomMatrix(random, rows, columns)), Math.min(rows, columns), `${where}: full rank`);
}

function checkCholesky(random: Random, where: string): void {
  const n = side(random);
  const b = randomMatrix(random, n, n);
  const a = product(b, transpose(b)).map((row, r) => row.map((value, c) => value + (r === c ? n : 0)));
  const lower = cholesky(a);
  assert.ok(!isSpreadsheetErrorValue(lower), where);
  assertClose(product(lower, transpose(lower)), a, PROPERTY_TOLERANCE * largestEntry(a) * n, `${where}: L·Lᵀ = A`);
  assert.ok(
    lower.every((row, r) => row.every((value, c) => (c > r ? value === 0 : c < r || value > 0))),
    `${where}: lower with a positive diagonal`,
  );
}

const CHECKS = [checkSolve, checkEigen, checkSvd, checkRank, checkCholesky];

describe("generated matrices", () => {
  const baseSeed = Number(process.env["LINEAR_ALGEBRA_SEED"] ?? Date.now() % 1_000_000);

  it(`solve, decompose and measure as the properties say (seed ${baseSeed})`, () => {
    console.log(`linear algebra seed ${baseSeed}`);
    Array.from({ length: GENERATED_CASES }, (_, offset) => baseSeed + offset).forEach((seed) => {
      const random = seededRandom(seed);
      CHECKS.forEach((check) => check(random, `seed ${seed} ${check.name}`));
    });
  });
});

/** Whether a loop of sweeps settles when the first `rotating` sweeps rotate something and the next does not, and how many it ran. */
function sweepsRun(rotating: number): { settled: boolean; sweeps: number } {
  const work: SweepWork = { sweeps: 0 };
  const calls = { made: 0 };
  const settled = sweepUntilSettled(() => (calls.made += 1) <= rotating, work);
  assert.equal(work.sweeps, calls.made, "every sweep is counted");
  return { settled, sweeps: work.sweeps };
}

describe("the sweeps a Jacobi decomposition runs", () => {
  it(`settle when the ${SWEEP_BOUND}th sweep rotates nothing, and stop there when it still rotates`, () => {
    assert.deepEqual(sweepsRun(0), { settled: true, sweeps: 1 });
    assert.deepEqual(sweepsRun(SWEEP_BOUND - 1), { settled: true, sweeps: SWEEP_BOUND });
    assert.deepEqual(sweepsRun(SWEEP_BOUND), { settled: false, sweeps: SWEEP_BOUND });
    assert.deepEqual(sweepsRun(SWEEP_BOUND + 1), { settled: false, sweeps: SWEEP_BOUND });
  });
});

describe("a large matrix", () => {
  it(`decomposes a ${LARGE_SIDE}×${LARGE_SIDE} matrix in at most ${LARGE_SIDE_SWEEPS} sweeps, and solves it`, () => {
    const random = seededRandom(LARGE_SIDE);
    const a = randomMatrix(random, LARGE_SIDE, LARGE_SIDE);
    const [eigenWork, svdWork]: SweepWork[] = [{ sweeps: 0 }, { sweeps: 0 }];
    const eigen = symmetricEigen(symmetricOf(a), eigenWork);
    const svd = singularValueDecomposition(a, svdWork);
    const solved = solveSystem(a, randomMatrix(random, LARGE_SIDE, 1));
    assert.ok(![eigen, svd, solved].some(isSpreadsheetErrorValue));
    [eigenWork, svdWork].forEach(({ sweeps }) => assert.ok(sweeps >= 1 && sweeps <= LARGE_SIDE_SWEEPS, `${sweeps} sweeps`));
  });
});
