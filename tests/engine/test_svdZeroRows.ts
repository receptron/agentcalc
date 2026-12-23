// The SVD of a tall table followed by rows of zeros: those rows round nothing, so they change neither the Jacobi sweeps'
// rotations nor the singular values and unsigned right vectors (a completed left vector can take a zero row's coordinate,
// and V's signs follow U's). Checked against numpy's svd and scikit-learn's NMF (fixtures/svd-zero-rows-reference.json,
// from tests/tools/generate_svd_zero_rows_reference.py), then generated tables padded and not, which print their seed;
// rerun them with SVD_ZERO_ROWS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { pairSupport, subnormalRounding, touchesSubnormals } from "../../src/engine/functions/pairSupport.ts";
import { bayesianRidge } from "../../src/engine/functions/bayesian-ridge-math.ts";
import { singularValueDecomposition, tallKeptSvd, type Svd } from "../../src/engine/functions/svd-math.ts";
import { nmfTable } from "../../src/engine/functions/nmf-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { Matrix } from "../../src/engine/functions/matrix-math.ts";
import type { CellArray } from "../../src/engine/types.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials, type Random } from "./seededRandom.ts";

// numpy's LAPACK and the engine's Jacobi sweeps round differently: values are compared relative to σmax, vectors by
// VECTOR_ROUNDINGS·ε·σmax over the closest gap between values.
const VALUE_TOLERANCE = 1e-12;
const VECTOR_ROUNDINGS = 64;
const NMF_TOLERANCE = 1e-9;
const TRIALS = 200;
const MOST_ZERO_ROWS = 2000;
const MOST_ROWS = 6;
const MOST_COLUMNS = 4;
// A near-identity table's off-diagonal entries lie between these powers of two below 1: where the allowance decides a rotation.
const SHALLOWEST_OFFSET = 30;
const DEEPEST_OFFSET = 50;
// Tables are scaled by a power of two up to this far either side of 1.
const SCALE_SPREAD = 40;

interface ZeroRowsCase {
  table: number[][];
  zero_rows: number;
  values: number[];
  v: number[][];
  nmf: { weights: number[][]; components: number[][]; error: number };
}

const isMatrix = (value: unknown): value is number[][] =>
  Array.isArray(value) && value.every((row) => Array.isArray(row) && row.every((cell) => typeof cell === "number"));
const isNmf = (value: unknown): value is ZeroRowsCase["nmf"] =>
  isObject(value) && isMatrix(Reflect.get(value, "weights")) && isMatrix(Reflect.get(value, "components")) && typeof Reflect.get(value, "error") === "number";
const isCase = (value: unknown): value is ZeroRowsCase =>
  isObject(value) &&
  isMatrix(Reflect.get(value, "table")) &&
  typeof Reflect.get(value, "zero_rows") === "number" &&
  isMatrix([Reflect.get(value, "values")]) &&
  isMatrix(Reflect.get(value, "v")) &&
  isNmf(Reflect.get(value, "nmf"));
const CASES = referenceCases("svd-zero-rows-reference.json", isCase);

/** How far numpy's and the engine's right vectors may differ: they are as accurate as the values are apart. */
function vectorTolerance(values: readonly number[]): number {
  const closestGap = values.slice(1).reduce((least, value, at) => Math.min(least, (values[at] ?? 0) - value), Infinity);
  return (VECTOR_ROUNDINGS * Number.EPSILON * (values[0] ?? 0)) / closestGap;
}

const padded = (table: Matrix, zeroRows: number): Matrix => [...table, ...Array.from({ length: zeroRows }, () => (table[0] ?? []).map(() => 0))];

function expectClose(actual: readonly number[][], expected: readonly number[][], tolerance: number, label: string): void {
  assert.equal(actual.length, expected.length, `${label} rows`);
  actual.forEach((row, r) => assert.equal(row.length, expected[r]?.length, `${label} row ${r} width`));
  actual.forEach((row, r) => row.forEach((value, c) => assert.ok(Math.abs(value - (expected[r]?.[c] ?? NaN)) <= tolerance, `${label}[${r}][${c}]: ${value}`)));
}

function svdOf(matrix: Matrix): Svd {
  const svd = singularValueDecomposition(matrix);
  if (isSpreadsheetErrorValue(svd)) throw new Error(`SVD answered ${svd.code}`);
  return svd;
}

function nmfPart(rows: Matrix, part: "weights" | "components" | "reconstruction_error"): CellArray {
  const answer = nmfTable({ data: { rows, kept: rows.map((_, index) => index), height: rows.length, width: rows[0]?.length ?? 0 }, count: 1, part });
  if (isSpreadsheetErrorValue(answer)) throw new Error(`NMF answered ${answer.code}`);
  return answer;
}

const numbersOf = (cells: CellArray): number[][] => cells.map((row) => row.map((cell) => (typeof cell === "number" ? cell : NaN)));

describe("pairSupport", () => {
  it("counts the rows where either column is not 0", () => {
    assert.equal(pairSupport([1, 0, 0, 2], [0, 0, 3, 4]), 3);
    assert.equal(pairSupport([1, 2], [3, 4]), 2);
    assert.equal(pairSupport([1e-320, 0], [0, -1e-320]), 2);
  });

  it("counts nothing for empty or all-zero columns, and counts NaN and infinities as not 0", () => {
    assert.equal(pairSupport([], []), 0);
    assert.equal(pairSupport([0, 0, -0], [0, -0, 0]), 0);
    assert.equal(pairSupport([NaN, 0, 0], [0, Infinity, 0]), 2);
  });

  it("reads a shorter second column as 0 past its end", () => {
    assert.equal(pairSupport([0, 0, 5], [1]), 2);
  });
});

describe("touchesSubnormals and subnormalRounding", () => {
  const smallestNormal = 2 ** -1022;

  it("finds an entry of either column, or a product of two, below the normal range", () => {
    assert.ok(touchesSubnormals([Number.MIN_VALUE, 1], [0, 1]));
    assert.ok(touchesSubnormals([1, 0], [1, -3 * Number.MIN_VALUE]));
    assert.ok(touchesSubnormals([2 ** -600], [2 ** -600]));
    assert.ok(touchesSubnormals([smallestNormal], [0.5]));
  });

  it("finds none where every entry and product is normal or 0, or the columns are empty", () => {
    assert.ok(!touchesSubnormals([1, 0, smallestNormal], [0, 2 ** -969, 1]));
    assert.ok(!touchesSubnormals([0, 0], [0, -0]));
    assert.ok(!touchesSubnormals([], []));
  });

  it("is a few subnormals per row counted, and nothing over no rows", () => {
    assert.equal(subnormalRounding(0, 2), 0);
    assert.equal(subnormalRounding(3, 2), 9 * Number.MIN_VALUE);
  });
});

describe("a pair of normal entries at the allowance's edge", () => {
  const unrotated = (matrix: Matrix): Svd => {
    const kept = tallKeptSvd(matrix, 0, { sweeps: 0 });
    if (isSpreadsheetErrorValue(kept)) throw new Error(`answered ${kept.code}`);
    return kept;
  };

  it("still eliminates a dependent column whose sine is below the normal range", () => {
    const { values } = unrotated([
      [1.5, 2 ** -1022],
      [-1.5, -(2 ** -1022)],
    ]);
    assert.equal(values.length, 1);
  });

  it("keeps a subnormal sine that lowers the cosine with both columns still live", () => {
    const { u } = unrotated([
      [1.5, 2 ** -1022],
      [0, 2 ** -1022],
    ]);
    assert.equal(u[0]?.[1], 0);
  });

  it("turns a dependent column whose trial leaves only a subnormal residual, as before", () => {
    const large = (1031 / 1024) * 2 ** 1022;
    const { values } = unrotated([
      [large, 1],
      [-1.5 * large, -1.5],
    ]);
    assert.ok((values[1] ?? 0) <= Number.EPSILON, `σ₂ = ${values[1]}`);
  });

  it("turns a dependent column whose trial leaves it spent, though its residue keeps the cosine", () => {
    const large = (1094 / 1024) * 2 ** 1022;
    const { values } = unrotated([
      [large, 1],
      [-large, -1],
    ]);
    // Left unturned, σ₂ would be the second column's length, √2; turned, it is the residue's rounding, a few ε.
    assert.ok((values[1] ?? 0) <= 4 * Number.EPSILON, `σ₂ = ${values[1]}`);
  });

  it("is judged as by the column length where every row counts: a cosine just past ε·rows is not turned", () => {
    const { v } = unrotated([
      [1.01, 6.727951529228449e-16],
      [0, 1.01],
      [0, 1e-30],
    ]);
    assert.deepEqual(v, [
      [1, 0],
      [0, 1],
    ]);
  });

  it("turns a pair whose cross product passes the relative bar, though both lie near the subnormals", () => {
    const { u } = unrotated([
      [1, 2 ** -1020 + 4 * Number.MIN_VALUE],
      [0, 2 ** -969],
    ]);
    assert.equal(u[0]?.[1], 0);
  });
});

describe("a pair whose entries reach the subnormal range", () => {
  const SUBNORMAL_ENTRY = 3 * Number.MIN_VALUE;
  const SMALLEST_NORMAL = 2 ** -1022;
  const LEADING = [1.99, 1.95, 1.97, 1.92, 1.97, 1.95, 1.95, 1.95, 1.95, 1.95];
  const ZERO_ROWS = 10;
  // Each column is two rows of a large value beside a column of subnormal and smallest-normal entries: rounding alone
  // once turned that pair back and forth until the sweeps ran out.
  const columnsWith = (extraZeros: number): Matrix => {
    const zeros = Array.from({ length: ZERO_ROWS + extraZeros }, () => 0);
    const small = [SUBNORMAL_ENTRY, -SUBNORMAL_ENTRY, SMALLEST_NORMAL, -SMALLEST_NORMAL, ...zeros.slice(2)];
    return [...LEADING.map((x) => [x, -x, ...zeros]), small];
  };

  // A normal column one step above the subnormals beside a column far larger: the sine that would turn them is below
  // the normal range, and applying it once swapped two entries back and forth until the sweeps ran out.
  const NEAR_SUBNORMAL = SMALLEST_NORMAL + 64 * Number.MIN_VALUE;
  const OFFSET = 11 * Number.MIN_VALUE;
  const NEAR_LEADING = [
    1.99, 1.98, 1.979, 1.975, 1.977, 1.98, 1.975, 1.98, 1.977, 1.975, 1.979, 1.98, 1.979, 1.979, 1.977, 1.973, 1.98, 1.979, 1.979, 1.977, 1.98, 1.979, 1.98,
    1.98, 1.977, 1.977, 1.979, 1.98, 1.979, 1.975, 1.979,
  ];
  const nearSubnormalColumns = (extraZeros: number): Matrix => {
    const zeros = Array.from({ length: NEAR_LEADING.length + extraZeros }, () => 0);
    const small = [NEAR_SUBNORMAL + OFFSET, NEAR_SUBNORMAL - OFFSET, -NEAR_SUBNORMAL, -NEAR_SUBNORMAL, ...zeros.slice(2)];
    return [...NEAR_LEADING.map((x) => [x, -x, ...zeros]), small];
  };

  // A cross product past the bar whose sine still rounds to 0: that turn changes nothing and must not count as one.
  const ZERO_SINE_LEADING = [
    1.99, 1.9899, 1.99, 1.9897, 1.9899, 1.9897, 1.9899, 1.989, 1.99, 1.9895, 1.9898, 1.9895, 1.9899, 1.9897, 1.9897, 1.9899, 1.9897, 1.9896, 1.9898, 1.99,
    1.9894, 1.9899, 1.9899, 1.99, 1.99, 1.9898, 1.99, 1.99, 1.9892, 1.99, 1.9897, 1.9899, 1.9899, 1.9893, 1.99, 1.9895, 1.9894, 1.9899, 1.99, 1.99, 1.9898,
    1.99, 1.9895, 1.9898, 1.99, 1.99, 1.99, 1.9891, 1.9899,
  ];
  const ZERO_SINE_OFFSET = 12 * Number.MIN_VALUE;
  const zeroSineColumns = (extraZeros: number): Matrix => {
    const zeros = Array.from({ length: ZERO_SINE_LEADING.length + extraZeros }, () => 0);
    const small = [SMALLEST_NORMAL + ZERO_SINE_OFFSET, SMALLEST_NORMAL, -2 * SMALLEST_NORMAL - ZERO_SINE_OFFSET, ...zeros.slice(1)];
    return [...ZERO_SINE_LEADING.map((x) => [x, -x, ...zeros]), small];
  };

  const expectFiniteFit = (columns: Matrix): void => {
    const ys = [1, -1, ...Array.from({ length: (columns[0]?.length ?? 0) - 2 }, () => 0)];
    const work = { sweeps: 0, updates: 0 };
    const fit = bayesianRidge({ columns, ys }, work);
    assert.ok(!isSpreadsheetErrorValue(fit), `answered ${JSON.stringify(fit)} after ${work.sweeps} sweeps`);
    assert.ok(fit.coefficients.every(Number.isFinite));
  };

  [0, 5].forEach((extraZeros) => {
    it(`settles where the sine is below the normal range, with ${extraZeros} more rows of zeros`, () => expectFiniteFit(nearSubnormalColumns(extraZeros)));

    it(`settles where the sine rounds to 0, with ${extraZeros} more rows of zeros`, () => expectFiniteFit(zeroSineColumns(extraZeros)));

    it(`settles, and BayesianRidge answers finite coefficients, with ${extraZeros} more rows of zeros`, () => {
      const columns = columnsWith(extraZeros);
      const ys = [1, -1, ...Array.from({ length: (columns[0]?.length ?? 0) - 2 }, () => 0)];
      const work = { sweeps: 0, updates: 0 };
      const fit = bayesianRidge({ columns, ys }, work);
      assert.ok(!isSpreadsheetErrorValue(fit), `answered ${JSON.stringify(fit)} after ${work.sweeps} sweeps`);
      assert.ok(fit.coefficients.every(Number.isFinite));
    });
  });
});

describe("SVD and NMF of a table followed by rows of zeros, against numpy and scikit-learn", () => {
  it("answers numpy's singular values and right vectors", () => {
    CASES.forEach(({ table, zero_rows: zeroRows, values, v }, index) => {
      const svd = svdOf(padded(table, zeroRows));
      values.forEach((value, at) => assert.ok(Math.abs((svd.values[at] ?? NaN) - value) <= VALUE_TOLERANCE * (values[0] ?? 1), `case ${index} σ${at}`));
      expectClose(svd.v, v, vectorTolerance(values), `case ${index} V`);
    });
  });

  it("answers scikit-learn's NMF components, weights and error", () => {
    CASES.forEach(({ table, zero_rows: zeroRows, nmf }, index) => {
      const rows = padded(table, zeroRows);
      expectClose(numbersOf(nmfPart(rows, "components")), nmf.components, NMF_TOLERANCE, `case ${index} components`);
      expectClose(numbersOf(nmfPart(rows, "weights")).slice(0, table.length), nmf.weights, NMF_TOLERANCE, `case ${index} weights`);
      expectClose(numbersOf(nmfPart(rows, "reconstruction_error")), [[nmf.error]], NMF_TOLERANCE, `case ${index} error`);
    });
  });
});

/** A table near the identity, its other entries far below 1, or one of any entries; scaled by a power of two. */
function generatedTable(random: Random): Matrix {
  const rows = 2 + Math.floor(random() * (MOST_ROWS - 1));
  const columns = 2 + Math.floor(random() * Math.min(rows - 1, MOST_COLUMNS - 1));
  const nearIdentity = random() < 0.5;
  const scale = 2 ** (Math.floor(random() * 2 * SCALE_SPREAD) - SCALE_SPREAD);
  const entry = (row: number, column: number): number =>
    nearIdentity
      ? (row === column ? 1 : 0) + (random() - 0.5) * 2 ** -(SHALLOWEST_OFFSET + Math.floor(random() * (DEEPEST_OFFSET - SHALLOWEST_OFFSET)))
      : random() - 0.5;
  return Array.from({ length: rows }, (_, row) => Array.from({ length: columns }, (_cell, column) => entry(row, column) * scale));
}

const valuesAndVectors = (svd: Svd): string => JSON.stringify([svd.values, svd.v]);

describe("SVD with rows of zeros appended", () => {
  const seed = Number(process.env["SVD_ZERO_ROWS_SEED"] ?? Date.now() % 1_000_000);

  it(`answers the same singular values and right vectors, digit for digit (seed ${seed})`, () => {
    forTrials(seed, TRIALS, (random) => {
      const table = generatedTable(random);
      const zeroRows = 1 + Math.floor(random() * MOST_ZERO_ROWS);
      assert.equal(
        valuesAndVectors(svdOf(padded(table, zeroRows))),
        valuesAndVectors(svdOf(table)),
        `seed ${seed}: ${JSON.stringify(table)} + ${zeroRows} zero rows`,
      );
    });
  });

  it(`rotates the same in the kept SVD, digit for digit (seed ${seed})`, () => {
    forTrials(seed, TRIALS, (random) => {
      const table = generatedTable(random);
      const zeroRows = 1 + Math.floor(random() * MOST_ZERO_ROWS);
      const plain = tallKeptSvd(table, 0, { sweeps: 0 });
      const long = tallKeptSvd(padded(table, zeroRows), 0, { sweeps: 0 });
      assert.ok(!isSpreadsheetErrorValue(plain) && !isSpreadsheetErrorValue(long), `seed ${seed}: settles`);
      assert.equal(
        JSON.stringify([long.values, long.v]),
        JSON.stringify([plain.values, plain.v]),
        `seed ${seed}: ${JSON.stringify(table)} + ${zeroRows} zero rows`,
      );
    });
  });
});
