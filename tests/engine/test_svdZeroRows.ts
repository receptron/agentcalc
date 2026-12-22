// The SVD of a table followed by rows of zeros: those rows round nothing, so they change neither the Jacobi sweeps'
// rotations nor the answer. Checked against numpy's svd and scikit-learn's NMF (fixtures/svd-zero-rows-reference.json,
// from tests/tools/generate_svd_zero_rows_reference.py), then generated tables padded and not, which print their seed;
// rerun them with SVD_ZERO_ROWS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { pairSupport } from "../../src/engine/functions/pairSupport.ts";
import { singularValueDecomposition, tallKeptSvd, type Svd } from "../../src/engine/functions/svd-math.ts";
import { nmfTable } from "../../src/engine/functions/nmf-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { Matrix } from "../../src/engine/functions/matrix-math.ts";
import type { CellArray } from "../../src/engine/types.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials, type Random } from "./seededRandom.ts";

// numpy's LAPACK and the engine's Jacobi sweeps round differently: values to a few ε of σmax, vectors to a few ε of
// σmax over the closest gap between values.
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

  it(`rotates the same in the pairwise floor, digit for digit (seed ${seed})`, () => {
    forTrials(seed, TRIALS, (random) => {
      const table = generatedTable(random);
      const zeroRows = 1 + Math.floor(random() * MOST_ZERO_ROWS);
      const plain = tallKeptSvd(table, 0, { sweeps: 0 }, "pair");
      const long = tallKeptSvd(padded(table, zeroRows), 0, { sweeps: 0 }, "pair");
      assert.ok(!isSpreadsheetErrorValue(plain) && !isSpreadsheetErrorValue(long), `seed ${seed}: settles`);
      assert.equal(
        JSON.stringify([long.values, long.v]),
        JSON.stringify([plain.values, plain.v]),
        `seed ${seed}: ${JSON.stringify(table)} + ${zeroRows} zero rows`,
      );
    });
  });
});
