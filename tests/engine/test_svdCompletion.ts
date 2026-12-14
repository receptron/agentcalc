// The SVD's left vectors for singular values at or below σmax·ε are completed: each is the residual of the first unit
// coordinate vector with the largest residual off the vectors before it, normalised. The generated check rebuilds
// that pick by projecting every coordinate, here in the test, and accepts any coordinate whose residual is within
// rounding of the largest. Rerun with SVD_COMPLETION_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { seededRandom, type Random } from "./seededRandom.ts";
import { singularValueDecomposition } from "../../src/engine/functions/svd-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { Matrix } from "../../src/engine/functions/matrix-math.ts";

const GENERATED_CASES = 400;
const MOST_ROWS = 40;
const MOST_COLUMNS = 5;
const CLOSE = 1e-12;
const LARGE_ROWS = 20_000;

const column = (matrix: Matrix, index: number): number[] => matrix.map((row) => row[index] ?? 0);
const dotOf = (left: readonly number[], right: readonly number[]): number => left.reduce((sum, value, at) => sum + value * (right[at] ?? 0), 0);
const lengthOf = (vector: readonly number[]): number => Math.sqrt(dotOf(vector, vector));

/** e_k less its projections on `basis`, twice over: the test's own Gram–Schmidt. */
function residualOf(coordinate: number, rows: number, basis: readonly number[][]): number[] {
  const start = Array.from({ length: rows }, (_, at) => (at === coordinate ? 1 : 0));
  const pass = (vector: number[]): number[] =>
    basis.reduce((remaining, unit) => {
      const along = dotOf(unit, remaining);
      return remaining.map((value, at) => value - along * (unit[at] ?? 0));
    }, vector);
  return pass(pass(start));
}

/** Whether `completed` is the normalised residual of a coordinate whose residual is within rounding of the largest. */
function isLargestResidual(completed: readonly number[], basis: readonly number[][]): boolean {
  const residuals = completed.map((_, coordinate) => residualOf(coordinate, completed.length, basis));
  const largest = Math.max(...residuals.map(lengthOf));
  return residuals.some((residual) => {
    const size = lengthOf(residual);
    return size >= largest - CLOSE && residual.every((value, at) => Math.abs(value / size - (completed[at] ?? 0)) <= CLOSE);
  });
}

const entry = (random: Random, kind: number): number =>
  kind === 0 ? Math.floor(random() * 5) - 2 : kind === 1 ? random() * 2 - 1 : 2 ** (Math.floor(random() * 60) - 30);

/** A tall matrix made rank-deficient one of several ways: a repeated, zero, constant or scaled column, or all zeros. */
function deficientMatrix(random: Random): Matrix {
  const [rows, columns, kind, how] = [
    1 + Math.floor(random() * MOST_ROWS),
    1 + Math.floor(random() * MOST_COLUMNS),
    Math.floor(random() * 3),
    Math.floor(random() * 5),
  ];
  const tall = Math.max(rows, columns);
  return Array.from({ length: tall }, () => {
    const row = Array.from({ length: columns }, () => entry(random, kind));
    const first = row[0] ?? 0;
    const deficient = [first, 0, 1, first * 3, 0][how] ?? 0;
    return how === 4 ? row.map(() => 0) : [...row.slice(0, -1), deficient];
  });
}

/** The left vectors completed for `matrix`: those whose singular value is at or below σmax·ε, with the ones before them. */
function completedColumns(matrix: Matrix): { completed: number[]; before: number[][] }[] {
  const svd = singularValueDecomposition(matrix);
  assert.ok(!isSpreadsheetErrorValue(svd));
  const floor = (svd.values[0] ?? 0) * Number.EPSILON;
  const columns = svd.values.map((_, index) => column(svd.u, index));
  return svd.values.flatMap((value, index) => (value > floor ? [] : [{ completed: columns[index] ?? [], before: columns.slice(0, index) }]));
}

describe("the SVD's completed left vectors", () => {
  const baseSeed = Number(process.env["SVD_COMPLETION_SEED"] ?? Date.now() % 1_000_000);

  it(`are the residual of the coordinate with the largest residual (seed ${baseSeed})`, () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }, () => deficientMatrix(random)).forEach((matrix, index) =>
      completedColumns(matrix).forEach(({ completed, before }) =>
        // The SVD turns each column's sign; the residual's direction is the same either way.
        assert.ok(
          isLargestResidual(completed, before) ||
            isLargestResidual(
              completed.map((value) => -value),
              before,
            ),
          `case ${index}`,
        ),
      ),
    );
  });

  it("start from the first coordinate when every coordinate's residual is the same", () => {
    const [{ completed }] = completedColumns(Array.from({ length: 4 }, () => [0]));
    assert.deepEqual(completed, [1, 0, 0, 0]);
  });

  it(`are completed for ${LARGE_ROWS} rows without a rows × rows table`, () => {
    const matrix = Array.from({ length: LARGE_ROWS }, (_, row) => [row + 1, 0]);
    const [{ completed, before }] = completedColumns(matrix);
    assert.ok(Math.abs(lengthOf(completed) - 1) <= CLOSE);
    before.forEach((unit) => assert.ok(Math.abs(dotOf(unit, completed)) <= CLOSE));
    // The first row's value is the smallest, so its coordinate has the largest residual.
    assert.ok(completed.every((value) => Math.abs(value) <= Math.abs(completed[0] ?? 0)));
  });
});
