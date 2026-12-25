// The SVD's left vectors for singular values at or below σmax·ε that are not directions the sweeps resolved are
// completed: each is the residual of the first unit coordinate vector with the largest residual off the kept vectors and
// the completions before it, normalised. The generated check rebuilds
// that pick by projecting every coordinate, here in the test, and accepts any coordinate whose residual is within
// rounding of the largest; the fixtures name the coordinate. Rerun with SVD_COMPLETION_SEED=<seed>. Past a cap on
// how many tied coordinates are projected the pick can differ; the generated matrices have fewer rows than the cap.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { seededRandom, type Random } from "./seededRandom.ts";
import { singularValueDecomposition, singularValues, type Svd } from "../../src/engine/functions/svd-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { Matrix } from "../../src/engine/functions/matrix-math.ts";

const GENERATED_CASES = 400;
const MOST_ROWS = 40;
const MOST_COLUMNS = 5;
const CLOSE = 1e-12;
const LARGE_ROWS = 20_000;
// Projecting every tied coordinate of LARGE_ROWS rows took tens of seconds; the capped projection takes well under one.
// Measured, not a test timeout: the work is synchronous, so node:test's timer cannot fire before it ends.
const AT_ONCE_MS = 10_000;

/** `work`'s answer, failing when it takes AT_ONCE_MS or longer. */
function atOnce<T>(work: () => T): T {
  const start = performance.now();
  const answer = work();
  const elapsed = performance.now() - start;
  assert.ok(elapsed < AT_ONCE_MS, `took ${Math.round(elapsed)} ms`);
  return answer;
}
const NEAR_EPSILON_SHARE = 0.25;
const NEAR_EPSILON_SIZES = 4;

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

const HALF_EPSILON = Number.EPSILON / 2;

/** A block of entries near ε in size beside a 1: its singular values sit at or below σmax·ε, where U mixes vectors the
 *  sweeps kept with completions. */
function nearEpsilonBlock(random: Random): Matrix {
  const size = 3 + Math.floor(random() * NEAR_EPSILON_SIZES);
  return Array.from({ length: size }, (_, row) =>
    Array.from({ length: size }, (_, at) => (row === 0 && at === 0 ? 1 : row === 0 || at === 0 ? 0 : Math.floor(random() * 4) * HALF_EPSILON)),
  );
}

/** A tall matrix made rank-deficient one of several ways: a repeated, zero, constant or scaled column, all zeros, or a
 *  near-ε block. */
function deficientMatrix(random: Random): Matrix {
  if (random() < NEAR_EPSILON_SHARE) return nearEpsilonBlock(random);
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

// Near σmax·ε, A·vⱼ/σⱼ cancels, so the rounding of vⱼ and of each row's sum is magnified by Σ|aᵢₖvₖ|/σⱼ: this many times
// a row's length of ε of that covers the measured cases.
const PRODUCT_ROUNDINGS = 4;
// Where that allowance passes √ε, A·vⱼ/σⱼ names a direction to fewer than half the digits, too few to tell it from a
// completion beside it, and the column is judged as a completion.
const NAMED_DIRECTION = Math.sqrt(Number.EPSILON);

/** Whether U's column `index` is unit and orthogonal to every other column, to CLOSE. */
function isOrthonormalIn(u: Matrix, index: number): boolean {
  const columns = (u[0] ?? []).map((_, at) => column(u, at));
  const own = columns[index] ?? [];
  return columns.every((other, at) => Math.abs(dotOf(own, other) - (at === index ? 1 : 0)) <= CLOSE);
}

/** Whether U's column `index` is the SVD's own direction A·vⱼ/σⱼ rather than a completion: each entry within the
 *  rounding of its row's product, which near σmax·ε is far past CLOSE, and the column orthonormal in U to CLOSE, so a
 *  completion that slips within that rounding is still judged as one. */
function isComputed(matrix: Matrix, svd: Svd, index: number): boolean {
  const value = svd.values[index] ?? 0;
  if (!(value > 0) || !isOrthonormalIn(svd.u, index)) return false;
  const v = column(svd.v, index);
  const rounding = (row: readonly number[]): number =>
    (PRODUCT_ROUNDINGS * row.length * Number.EPSILON * row.reduce((sum, entry, at) => sum + Math.abs(entry * (v[at] ?? 0)), 0)) / value;
  const allowances = matrix.map((row) => CLOSE + rounding(row));
  if (!allowances.every((allowance) => allowance <= NAMED_DIRECTION)) return false;
  return matrix.every((row, at) => Math.abs(dotOf(row, v) / value - (svd.u[at]?.[index] ?? 0)) <= (allowances[at] ?? 0));
}

/** A tall matrix of real entries whose last column repeats or triples its first: its σ below σmax·ε is rounding. */
function dependentColumnMatrix(random: Random): Matrix {
  const [rows, columns] = [2 + Math.floor(random() * MOST_ROWS), 2 + Math.floor(random() * (MOST_COLUMNS - 1))];
  const factor = random() < 0.5 ? 1 : 3;
  return Array.from({ length: Math.max(rows, columns) }, () => {
    const row = Array.from({ length: columns - 1 }, () => random() * 2 - 1);
    return [...row, (row[0] ?? 0) * factor];
  });
}

function svdOf(matrix: Matrix): Svd {
  const svd = singularValueDecomposition(matrix);
  assert.ok(!isSpreadsheetErrorValue(svd));
  return svd;
}

/** Whether each of `svd`'s completed left vectors is the residual of the coordinate with the largest residual. The SVD
 *  turns each column's sign; the residual's direction is the same either way. */
const completionsHold = (matrix: Matrix, svd: Svd = svdOf(matrix)): boolean =>
  completedColumns(matrix, svd).every(
    ({ completed, before }) =>
      isLargestResidual(completed, before) ||
      isLargestResidual(
        completed.map((value) => -value),
        before,
      ),
  );

/** The left vectors completed for `matrix`: those whose singular value is at or below σmax·ε and that are not its own
 *  direction, each with the vectors it was completed off (every kept one, and the completions before it). */
function completedColumns(matrix: Matrix, svd: Svd = svdOf(matrix)): { completed: number[]; before: number[][] }[] {
  const floor = (svd.values[0] ?? 0) * Number.EPSILON;
  const columns = svd.values.map((_, index) => column(svd.u, index));
  const kept = svd.values.map((value, index) => value > floor || isComputed(matrix, svd, index));
  const keptColumns = columns.filter((_, index) => kept[index]);
  const completedBefore = (index: number): number[][] => columns.slice(0, index).filter((_, at) => !kept[at]);
  return columns.flatMap((completed, index) => (kept[index] ? [] : [{ completed, before: [...keptColumns, ...completedBefore(index)] }]));
}

describe("the SVD's completed left vectors", () => {
  const baseSeed = Number(process.env["SVD_COMPLETION_SEED"] ?? Date.now() % 1_000_000);

  it(`are the residual of the coordinate with the largest residual (seed ${baseSeed})`, () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }, () => deficientMatrix(random)).forEach((matrix, index) => assert.ok(completionsHold(matrix), `case ${index}`));
  });

  it(`complete every vector below σmax·ε of a table with a repeated or scaled column, whose direction is rounding (seed ${baseSeed})`, () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }, () => dependentColumnMatrix(random)).forEach((matrix, index) => {
      const svd = singularValueDecomposition(matrix);
      assert.ok(!isSpreadsheetErrorValue(svd));
      const floor = (svd.values[0] ?? 0) * Number.EPSILON;
      const columns = svd.values.map((_, at) => column(svd.u, at));
      svd.values.forEach((value, at) => {
        if (value > floor) return;
        const completed = columns[at] ?? [];
        const before = columns.slice(0, at);
        assert.ok(
          isLargestResidual(completed, before) ||
            isLargestResidual(
              completed.map((entry) => -entry),
              before,
            ),
          `case ${index}`,
        );
      });
    });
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

// A·v/σ's rounding near σmax·ε, and a corruption within it (Codex review of #639).
const CORRUPTION = 1e-9;

/** `svd` with U's column `index` moved by CORRUPTION in its first entry. */
const corruptedAt = (svd: Svd, index: number): Svd => ({
  ...svd,
  u: svd.u.map((row, at) => row.map((entry, place) => (at === 0 && place === index ? entry + CORRUPTION : entry))),
});

describe("a direction just below σmax·ε, where A·v/σ rounds far past CLOSE", () => {
  // SVD_COMPLETION_SEED=834041's case 26: the sweeps resolve σ₂, and U keeps that direction rather than completing it.
  it("is left alone where the sweeps resolved it, and rejected when corrupted within its rounding", () => {
    const matrix = [
      [0.00048828125, 33554432, 0.00146484375],
      [1.862645149230957e-9, 0.00000762939453125, 5.587935447692871e-9],
      [9.313225746154785e-10, 0.0000152587890625, 2.7939677238464355e-9],
    ];
    const svd = svdOf(matrix);
    assert.equal(completedColumns(matrix, svd).length, 1);
    assert.ok(completionsHold(matrix, svd));
    assert.ok(!completionsHold(matrix, corruptedAt(svd, 1)));
  });

  // Columns x, y, 3x: σ₂ is not resolved, so U₂ is completed, and A·v₂/σ₂ lies within its rounding of it.
  it("is still checked as a completion where U completed it, and rejected when corrupted within that rounding", () => {
    const [x, y] = [
      [2 ** -4, 2 ** -29, 2 ** -30],
      [2 ** 25, 2 ** -10, 2 ** -1],
    ];
    const matrix = x.map((entry, row) => [entry, y[row] ?? 0, 3 * entry]);
    const svd = svdOf(matrix);
    assert.equal(completedColumns(matrix, svd).length, 2);
    assert.ok(completionsHold(matrix, svd));
    assert.ok(!completionsHold(matrix, corruptedAt(svd, 1)));
  });
});

describe("a tall table whose rows all tie", () => {
  const tied = (): Matrix => Array.from({ length: LARGE_ROWS }, () => [1, 1]);

  it(`completes a unit vector orthogonal to the one before it for ${LARGE_ROWS} rows at once`, () => {
    const [{ completed, before }] = atOnce(() => completedColumns(tied()));
    assert.ok(Math.abs(lengthOf(completed) - 1) <= CLOSE);
    before.forEach((unit) => assert.ok(Math.abs(dotOf(unit, completed)) <= CLOSE));
  });

  it("has the same singular values from singularValues, which completes nothing", () => {
    const svd = atOnce(() => singularValueDecomposition(tied()));
    assert.ok(!isSpreadsheetErrorValue(svd));
    assert.deepEqual(
      atOnce(() => singularValues(tied())),
      svd.values,
    );
  });
});

/** Rows near ε in size, two runs of them past the cap, beside a 1: the completion's projection reaches the complement
 *  only from some coordinates. */
function correlatedNearEpsilon(): Matrix {
  const run = 33;
  const repeated = (row: number[]): Matrix => Array.from({ length: run }, () => [...row]);
  return [[1, 0, 0, 0], ...repeated([0, 0.14 * Number.EPSILON, 0.2 * Number.EPSILON, 0]), ...repeated([0, 0.14 * Number.EPSILON, 0, 0]), [0, 0, 0, 0]];
}

/** The largest |qᵢ·qⱼ − δᵢⱼ| over the columns i of `q` whose σ is at or below σmax·ε (kept or completed) and every j. */
function completedDeparture(q: Matrix, values: readonly number[]): number {
  const columns = values.map((_, index) => column(q, index));
  const floor = (values[0] ?? 0) * Number.EPSILON;
  return values.reduce(
    (worst, value, i) =>
      value > floor ? worst : columns.reduce((most, other, j) => Math.max(most, Math.abs(dotOf(columns[i] ?? [], other) - (i === j ? 1 : 0))), worst),
    0,
  );
}

describe("a completion beside vectors near ε in size, in a table longer than the cap", () => {
  it("is a unit vector orthogonal to every other column of U for the tall table", () => {
    const svd = singularValueDecomposition(correlatedNearEpsilon());
    assert.ok(!isSpreadsheetErrorValue(svd));
    assert.ok(completedDeparture(svd.u, svd.values) <= CLOSE);
  });

  it("is a unit vector orthogonal to every other column of V for its transpose", () => {
    const tall = correlatedNearEpsilon();
    const svd = singularValueDecomposition(Array.from({ length: tall[0]?.length ?? 0 }, (_, at) => column(tall, at)));
    assert.ok(!isSpreadsheetErrorValue(svd));
    assert.ok(completedDeparture(svd.v, svd.values) <= CLOSE);
  });
});

// Each is [matrix, the coordinate each completed vector is the residual of]: the first with the strictly largest
// residual, as the vectors before it are projected off twice.
const FIXTURES: readonly (readonly [string, Matrix, readonly number[]])[] = [
  [
    "an exact tie off a vector",
    [
      [1, 0],
      [1, 0],
      [2, 0],
    ],
    [0],
  ],
  [
    "a near tie off a vector",
    [
      [1, 0],
      [1 + 3e-12, 0],
      [2, 0],
    ],
    [0],
  ],
  [
    "a winner whose estimate is second, within rounding",
    [
      [1 + 2 * Number.EPSILON, 0],
      [1, 0],
      [2, 0],
    ],
    [0],
  ],
  [
    "the reverse near tie",
    [
      [1 + 3e-12, 0],
      [1, 0],
      [2, 0],
    ],
    [1],
  ],
  [
    "vectors near ε in size",
    [
      [1, 0, 0, 0],
      [0, HALF_EPSILON, 2 * HALF_EPSILON, 0],
      [0, 2 * HALF_EPSILON, 0, 0],
      [0, 2 * HALF_EPSILON, HALF_EPSILON, 0],
    ],
    [3],
  ],
];

describe("the SVD's completed left vectors, for named matrices", () => {
  FIXTURES.forEach(([name, matrix, coordinates]) => {
    it(`are the residual of the first coordinate with the largest residual: ${name}`, () => {
      const completions = completedColumns(matrix);
      assert.equal(completions.length, coordinates.length);
      completions.forEach(({ completed, before }, at) => {
        const residual = residualOf(coordinates[at] ?? -1, completed.length, before);
        const size = lengthOf(residual);
        const sign = dotOf(residual, completed) < 0 ? -1 : 1;
        residual.forEach((value, row) => assert.ok(Math.abs((sign * value) / size - (completed[row] ?? 0)) <= CLOSE, `${name}, row ${row}`));
      });
    });
  });
});
