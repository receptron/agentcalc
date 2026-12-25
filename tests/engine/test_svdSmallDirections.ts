// Singular directions at or below σmax·ε that the matrix determines: kept as the sweeps compute them rather than
// completed, and the sweeps turn columns far below the largest to orthogonal on their own cosine. Checked against
// mpmath's 120-digit SVD, scikit-learn's NMF and scipy's orth / null_space (fixtures/svd-small-directions-reference.json,
// from tests/tools/generate_svd_small_directions_reference.py).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { singularValueDecomposition, singularValues, tallKeptSvd, type Svd } from "../../src/engine/functions/svd-math.ts";
import { leastSquares } from "../../src/engine/functions/pseudo-inverse-math.ts";
import { isResolved, rotatedRoundings, shiftRounding } from "../../src/engine/functions/rotationRounding.ts";
import { nmfTable } from "../../src/engine/functions/nmf-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { Matrix } from "../../src/engine/functions/matrix-math.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";

// Jacobi's values carry a few ε of each one's own size on these matrices, and its vectors a few ε over their gap.
const VALUE_TOLERANCE = 1e-12;
const DIRECTION_TOLERANCE = 1e-10;
const NMF_TOLERANCE = 1e-9;
const NMF_ERROR_TOLERANCE = 1e-6;
const SOLVE_TOLERANCE = 1e-12;
const PADDING_ROWS = 6;
const SMALLEST_SUBNORMAL = 2 ** -1074;

interface SvdCase {
  kind: "svd";
  name: string;
  matrix: number[][];
  values: number[];
  vectors: (number[] | null)[];
}
interface NmfCase {
  kind: "nmf";
  table: number[][];
  count: number;
  weights: number[][];
  components: number[][];
  error: number;
}
interface SubspaceCase {
  kind: "subspace";
  matrix: number[][];
  rcond: number | null;
  orth: number;
  null: number;
  cond: number | null;
}
type AnyCase = SvdCase | NmfCase | SubspaceCase;

const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((cell) => typeof cell === "number");
const isMatrix = (value: unknown): value is number[][] => Array.isArray(value) && value.every(isNumbers);
const kindOf = (value: unknown): unknown => (isObject(value) ? Reflect.get(value, "kind") : undefined);
const isSvdCase = (value: unknown): value is SvdCase =>
  kindOf(value) === "svd" && isObject(value) && isMatrix(Reflect.get(value, "matrix")) && isNumbers(Reflect.get(value, "values"));
const isNmfCase = (value: unknown): value is NmfCase => kindOf(value) === "nmf" && isObject(value) && isMatrix(Reflect.get(value, "components"));
const isSubspaceCase = (value: unknown): value is SubspaceCase => kindOf(value) === "subspace" && isObject(value) && isMatrix(Reflect.get(value, "matrix"));
const isAnyCase = (value: unknown): value is AnyCase => isSvdCase(value) || isNmfCase(value) || isSubspaceCase(value);
const CASES = referenceCases("svd-small-directions-reference.json", isAnyCase);

function svdOf(matrix: Matrix): Svd {
  const svd = singularValueDecomposition(matrix);
  if (isSpreadsheetErrorValue(svd)) throw new Error(`SVD answered ${svd.code}`);
  return svd;
}

const columnOf = (matrix: Matrix, index: number): number[] => matrix.map((row) => row[index] ?? 0);
const dotOf = (left: readonly number[], right: readonly number[]): number => left.reduce((sum, value, at) => sum + value * (right[at] ?? 0), 0);
const literal = (matrix: Matrix): string => `{${matrix.map((row) => row.join(",")).join(";")}}`;

/** The engine's vector on the side the SVD completes: U for a tall matrix, V for a wide one. */
const completedSide = (matrix: Matrix, svd: Svd): Matrix => (matrix.length >= (matrix[0]?.length ?? 0) ? svd.u : svd.v);

describe("rotationRounding", () => {
  it("adds a rotation's own rounding to what its pair carried, both columns alike under a 45° turn", () => {
    const [first, second] = rotatedRoundings([0, 0], [1, 1], { cos: 1, sin: 0 }, 2);
    assert.ok(first > 0 && first < 1e-14 && second > 0 && second < 1e-14);
    const [a, b] = rotatedRoundings([1e-10, 3e-10], [1, 2], { cos: Math.SQRT1_2, sin: -Math.SQRT1_2 }, 3);
    assert.ok(Math.abs(a - b) <= 1e-24 && a > Math.SQRT1_2 * 4e-10);
  });

  it("carries a column's rounding through a rotation that leaves it alone, and none from rows that cannot round", () => {
    const [kept] = rotatedRoundings([5e-12, 7], [1, 1e300], { cos: 1, sin: 0 }, 0);
    assert.ok(kept >= 5e-12 && kept < 5e-12 + 1e-15);
  });

  it("counts each entry a shift by a power of two did not keep, and nothing for an exact shift", () => {
    assert.equal(shiftRounding([1, -3, 0], [0.5, -1.5, 0], 1), 0);
    assert.equal(shiftRounding([2 ** -1074, 3 * 2 ** -1074], [0, 2 ** -1074], 1), 2 * SMALLEST_SUBNORMAL);
    assert.equal(shiftRounding([], [], 0), 0);
  });

  it("calls a column resolved only well beyond its rounding", () => {
    assert.ok(isResolved(1, 0));
    assert.ok(isResolved(1, 1e-9));
    assert.ok(!isResolved(1, 1e-7));
    assert.ok(!isResolved(1e-20, 1e-20));
    assert.ok(!isResolved(1, Infinity));
    assert.ok(!isResolved(1, NaN));
  });
});

/** Each singular value to a few ε of its own size, however far below the largest. */
function expectValues(svd: Svd, values: readonly number[], name: string): void {
  values.forEach((value, at) => assert.ok(Math.abs((svd.values[at] ?? NaN) - value) <= VALUE_TOLERANCE * value, `${name}: σ${at} is ${svd.values[at]}`));
}

const isGraded = ({ name }: SvdCase): boolean => name.startsWith("graded");

describe("singular values far below the largest, against mpmath", () => {
  CASES.filter(isSvdCase).forEach(({ name, matrix, values }) => {
    it(`answers each value to its own precision: ${name}`, () => expectValues(svdOf(matrix), values, name));
  });
});

// The graded cases are left out here: a direction there can carry more rounding than the SVD vouches for, and is
// completed as before.
describe("singular directions below σmax·ε that the matrix determines exactly, against mpmath", () => {
  CASES.filter(isSvdCase)
    .filter((reference) => !isGraded(reference))
    .forEach(({ name, matrix, vectors }) => {
      it(`answers every determined direction: ${name}`, () => {
        const svd = svdOf(matrix);
        const side = completedSide(matrix, svd);
        vectors.forEach((vector, at) => {
          if (vector === null) return;
          const along = Math.abs(dotOf(columnOf(side, at), vector));
          assert.ok(1 - along <= DIRECTION_TOLERANCE, `${name}: direction ${at} is ${1 - along} off`);
        });
      });
    });
});

function nmfPart(rows: Matrix, count: number, part: "weights" | "components" | "reconstruction_error"): number[][] {
  const data = { rows, kept: rows.map((_, index) => index), height: rows.length, width: rows[0]?.length ?? 0 };
  const answer = nmfTable({ data, count, part });
  if (isSpreadsheetErrorValue(answer)) throw new Error(`NMF answered ${answer.code}`);
  return answer.map((row) => row.map((cell) => (typeof cell === "number" ? cell : NaN)));
}

function expectClose(actual: number[][], expected: number[][], label: string): void {
  expected.forEach((row, r) =>
    row.forEach((value, c) => assert.ok(Math.abs((actual[r]?.[c] ?? NaN) - value) <= NMF_TOLERANCE * Math.max(1, Math.abs(value)), `${label}[${r}][${c}]`)),
  );
}

/** A residual this small is all rounding, so it is compared to its own size; an exact fit must stay exact. */
function expectError(actual: number, expected: number): void {
  if (expected === 0) assert.equal(actual, 0);
  else assert.ok(Math.abs(actual - expected) <= NMF_ERROR_TOLERANCE * expected, `error ${actual} against ${expected}`);
}

describe("NMF started from directions below σmax·ε, against scikit-learn", () => {
  CASES.filter(isNmfCase).forEach(({ table, count, weights, components, error }, index) => {
    it(`answers scikit-learn's weights, components and error (case ${index})`, () => {
      expectClose(nmfPart(table, count, "weights"), weights, "weights");
      expectClose(nmfPart(table, count, "components"), components, "components");
      expectError(nmfPart(table, count, "reconstruction_error")[0]?.[0] ?? NaN, error);
    });
  });
});

describe("MORTH, MNULL and MCOND of tiny dependent columns, against scipy and numpy", () => {
  CASES.filter(isSubspaceCase).forEach(({ matrix, rcond, orth, null: nullWidth, cond }) => {
    const option = rcond === null ? "" : `,${rcond}`;
    it(`answers scipy's widths and numpy's condition number for ${literal(matrix)}`, () => {
      assert.equal(spilledBeside(`=MORTH(${literal(matrix)}${option})`, [[0]])[0]?.length, orth);
      assert.equal(spilledBeside(`=MNULL(${literal(matrix)}${option})`, [[0]])[0]?.length, nullWidth);
      const answer = formulaValue(`=MCOND(${literal(matrix)})`);
      // numpy's cond is inf where σmin is 0; MCOND answers that #NUM!.
      if (cond === null) assert.equal(answer, "#NUM!");
      else assert.ok(typeof answer === "number" && Math.abs(answer - cond) <= VALUE_TOLERANCE * cond, `MCOND answered ${String(answer)}`);
    });
  });
});

describe("columns too small for the sweeps to turn", () => {
  it("keeps U orthonormal where two such columns repeat, completing the second", () => {
    const tiny = 2 ** -1070;
    const svd = svdOf([
      [1, 0, 0],
      [0, tiny, tiny],
      [0, 0, 0],
    ]);
    const columns = svd.values.map((_, index) => columnOf(svd.u, index));
    columns.forEach((first, i) =>
      columns.forEach((second, j) => assert.ok(Math.abs(dotOf(first, second) - (i === j ? 1 : 0)) <= Number.EPSILON, `u${i}·u${j}`)),
    );
  });

  it("keeps a direction near the subnormals at unit length, with its own singular value", () => {
    const small = 2 ** -51;
    const matrix = [
      [2 ** 1023, 0],
      [0, small],
      [0, small],
    ];
    const svd = svdOf(matrix);
    const kept = tallKeptSvd(matrix, 0);
    assert.ok(!isSpreadsheetErrorValue(kept));
    assert.deepEqual(kept.completed, [false, false]);
    [svd.values, singularValues(matrix), kept.values].forEach((values) => assert.deepEqual(values, [2 ** 1023, Math.hypot(small, small)]));
    assert.deepEqual(columnOf(kept.u, 1), columnOf(svd.u, 1));
    assert.ok(Math.abs(solvedSecond(matrix, [0, small, small]) - 1) <= SOLVE_TOLERANCE);
    expectOrthonormalColumns(svd.u, "u");
    expectOrthonormalColumns(svd.v, "v");
    const along = Math.abs(dotOf(columnOf(svd.u, 1), [0, Math.SQRT1_2, Math.SQRT1_2]));
    assert.ok(1 - along <= Number.EPSILON, `u1 is ${1 - along} off (0,1,1)/√2`);
  });
});

describe("kept and completed directions beside rows of zeros, and their order", () => {
  it("resolves the same direction with a row of zeros below", () => {
    const tiny = 2 ** -60;
    const matrix = [
      [1, 3 * tiny],
      [1, (-3 + 22 * Number.EPSILON) * tiny],
      [0, 3 * tiny],
    ];
    const padded = [...matrix, [0, 0]];
    [matrix, padded].forEach((table) => assert.ok(Math.abs(solvedSecond(table, columnOf(table, 1)) - 1) <= SOLVE_TOLERANCE));
    assert.deepEqual(columnOf(svdOf(padded).u, 1).slice(0, matrix.length), columnOf(svdOf(matrix).u, 1));
  });

  it("completes a spent column whether or not rows of zeros follow", () => {
    const matrix = [
      [1, 4 * Number.MIN_VALUE],
      [0, 0],
      [0, 2 ** -1023],
    ];
    const padded = [...matrix, ...Array.from({ length: PADDING_ROWS }, () => [0, 0])];
    [matrix, padded].forEach((table) => assert.deepEqual(columnOf(svdOf(table).u, 1).slice(0, matrix.length), [0, 1, 0]));
  });

  it("orders two columns whose shifted lengths round to one unit by their own lengths", () => {
    const small = 2 ** -51;
    const svd = svdOf([
      [2 ** 1023, 0, 0],
      [0, small, 0],
      [0, 0, small],
      [0, 0, small],
    ]);
    assert.deepEqual(svd.values, [2 ** 1023, Math.SQRT2 * small, small]);
    assert.deepEqual(columnOf(svd.v, 1), [0, 0, 1]);
  });

  it("completes a direction whose entry the shift rounded, and keeps one it carried exactly", () => {
    const direction = (units: number): number[] =>
      columnOf(
        svdOf([
          [2 ** 1023, 0],
          [0, 0],
          [0, units * 2 ** -52],
        ]).u,
        1,
      );
    assert.deepEqual(direction(3), [0, 1, 0]);
    assert.deepEqual(direction(4), [0, 0, 1]);
  });

  it("completes a direction off a kept vector that comes after it", () => {
    const svd = svdOf([
      [1, 3, 0],
      [3, 9, 0],
      [0, 0, 1e-25],
      [0, 0, 0],
    ]);
    expectOrthonormalColumns(svd.u, "u");
    assert.deepEqual(columnOf(svd.u, 2), [0, 0, 1, 0]);
  });
});

/** The second unknown of the least-squares solve of `matrix` against `column`, every singular value kept. */
function solvedSecond(matrix: Matrix, column: readonly number[]): number {
  const solved = leastSquares(
    matrix,
    column.map((value) => [value]),
    0,
  );
  if (isSpreadsheetErrorValue(solved)) throw new Error(`MLSTSQ answered ${solved.code}`);
  return solved.x[1]?.[0] ?? NaN;
}

function expectOrthonormalColumns(matrix: number[][], label: string): void {
  const columns = (matrix[0] ?? []).map((_, index) => columnOf(matrix, index));
  columns.forEach((first, i) =>
    columns.forEach((second, j) => assert.ok(Math.abs(dotOf(first, second) - (i === j ? 1 : 0)) <= 2 * Number.EPSILON, `${label}${i}·${label}${j}`)),
  );
}
