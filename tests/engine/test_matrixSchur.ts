// MSCHUR and MHESS against scipy.linalg.schur and hessenberg via tests/tools/generate_matrix_schur_reference.py.
// Where scipy's answer survives a rounding-level perturbation of the matrix, ours must match it entry by entry,
// signs included; elsewhere a sign or the order of blocks is decided by rounding, and only what every Schur or
// Hessenberg form keeps is checked: A = Z·T·Zᵀ, Z orthogonal, the shape of T, and T's eigenvalues.
// Rerun the printed seed with MATRIX_SCHUR_SEED=<seed> node --import tsx --test tests/engine/test_matrixSchur.ts.

import assert from "node:assert/strict";
import { it } from "node:test";
import { transpose } from "../../src/engine/functions/linear-algebra-math.ts";
import { realSchur } from "../../src/engine/functions/real-schur-math.ts";
import { SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import { identity, multiply, type Matrix } from "../../src/engine/functions/matrix-math.ts";
import { expectAll, spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

// The worst stable case lies within a few dozen ε of scipy, relative to the form's largest entry (Z's: 1).
const TOLERANCE = 1e-11;
// A = Z·T·Zᵀ and ZᵀZ = I accumulate a rounding error per transformation of the iteration.
const PROPERTY_TOLERANCE = 1e-10;
// Eigenvalues of a repeated or defective spectrum move by about √ε under rounding.
const EIGENVALUE_TOLERANCE = 1e-6;
const SEED = Number(process.env["MATRIX_SCHUR_SEED"] ?? Date.now());
const TRIALS = 40;
const MAX_SIDE = 7;
const ENTRY_RANGE = 5;
const SPARSE_SHARE = 0.4;

interface ReferenceCase {
  formula: string;
  first: Matrix;
  second: Matrix;
  stable: boolean;
}

const isMatrix = (value: unknown): value is Matrix =>
  Array.isArray(value) && value.every((row: unknown) => Array.isArray(row) && row.every((cell: unknown) => typeof cell === "number"));

const isCase = (value: unknown): value is ReferenceCase =>
  typeof value === "object" &&
  value !== null &&
  "formula" in value &&
  typeof value.formula === "string" &&
  "first" in value &&
  isMatrix(value.first) &&
  "second" in value &&
  isMatrix(value.second) &&
  "stable" in value &&
  typeof value.stable === "boolean";

function matrix(value: unknown): Matrix {
  assert.ok(isMatrix(value), JSON.stringify(value));
  return value;
}

const product = (a: Matrix, b: Matrix): Matrix => matrix(multiply(a, b));
const literal = (a: Matrix): string => "{" + a.map((row) => row.join(",")).join(";") + "}";
const inputOf = (formula: string): Matrix =>
  formula
    .slice(formula.indexOf("{") + 1, formula.lastIndexOf("}"))
    .split(";")
    .map((row) => row.split(",").map(Number));
/** The largest magnitude, 1 for a zero matrix: the scale a form's error is measured against. */
const largest = (a: Matrix): number => a.flat().reduce((most, value) => Math.max(most, Math.abs(value)), 0) || 1;

function close(actual: Matrix, expected: Matrix, label: string, tolerance: number, scale = largest(expected)): void {
  assert.deepEqual(
    actual.map((row) => row.length),
    expected.map((row) => row.length),
    label,
  );
  expected.forEach((row, i) =>
    row.forEach((x, j) => {
      const y = actual[i]?.[j];
      assert.ok(y !== undefined && Math.abs(x - y) <= scale * tolerance, `${label} [${i},${j}] expected ${x}, got ${y}`);
    }),
  );
}

/** The two stacked parts a formula spills: the form above the orthogonal factor. */
function parts(formula: string): [Matrix, Matrix] {
  const stacked = matrix(spilledBeside(formula, [[]]));
  const side = stacked.length / 2;
  return [stacked.slice(0, side), stacked.slice(side)];
}

/** Whether the subdiagonal entry at row i opens a 2×2 block. */
const opensBlock = (t: Matrix, i: number): boolean => (t[i + 1]?.[i] ?? 0) !== 0;

const subdiagonalPattern = (form: Matrix): boolean[] => form.slice(1).map((row, i) => (row[i] ?? 0) !== 0);

/** T's eigenvalues block by block, as [re, im] sorted by real then imaginary part. */
function blockEigenvalues(t: Matrix): [number, number][] {
  const values = t.flatMap((row, i): [number, number][] => {
    const a = row[i] ?? 0;
    if (i > 0 && opensBlock(t, i - 1)) return [];
    if (!opensBlock(t, i)) return [[a, 0]];
    const im = Math.sqrt(Math.abs(row[i + 1] ?? 0)) * Math.sqrt(Math.abs(t[i + 1]?.[i] ?? 0));
    return [
      [a, im],
      [a, -im],
    ];
  });
  return values.toSorted(([ar, ai], [br, bi]) => ar - br || ai - bi);
}

/** The shape every form keeps: zero below the first subdiagonal, and for T standard 2×2 blocks apart. */
function checkShape(name: string, form: Matrix, label: string): void {
  form.forEach((row, i) => row.forEach((value, j) => assert.ok(i - j <= 1 || value === 0, `${label} [${i},${j}] below the subdiagonal`)));
  if (name !== "MSCHUR") return;
  form.forEach((row, i) => {
    if (!opensBlock(form, i)) return;
    assert.ok(!opensBlock(form, i + 1), `${label} blocks at ${i} and ${i + 1} touch`);
    assert.equal(row[i], form[i + 1]?.[i + 1], `${label} block at ${i} has unequal diagonal`);
    assert.ok(Math.sign(row[i + 1] ?? 0) * Math.sign(form[i + 1]?.[i] ?? 0) === -1, `${label} block at ${i} is not a complex pair`);
  });
}

function checkProperties(formula: string, a: Matrix, form: Matrix, rotation: Matrix): void {
  const name = formula.slice(1, formula.indexOf("("));
  checkShape(name, form, formula);
  close(product(transpose(rotation), rotation), identity(a.length), `${formula} orthogonal`, PROPERTY_TOLERANCE, 1);
  close(product(product(rotation, form), transpose(rotation)), a, `${formula} reassembles`, PROPERTY_TOLERANCE, largest(a));
}

/** T's eigenvalues against scipy's, measured against the largest of them rather than T's largest entry, so a
 *  block's small off-diagonal entries count even beside a huge one. */
function checkEigenvalues(formula: string, form: Matrix, first: Matrix): void {
  const [mine, theirs] = [blockEigenvalues(form), blockEigenvalues(first)];
  close(mine, theirs, `${formula} eigenvalues`, EIGENVALUE_TOLERANCE, largest(theirs));
}

function checkReference({ formula, first, second, stable }: ReferenceCase): void {
  const [form, rotation] = parts(formula);
  checkProperties(formula, inputOf(formula), form, rotation);
  if (formula.startsWith("=MSCHUR")) checkEigenvalues(formula, form, first);
  if (!stable) return;
  // A 2×2 block split or kept open by a rounding-level entry would not show in the entries' tolerance.
  if (formula.startsWith("=MSCHUR")) assert.deepEqual(subdiagonalPattern(form), subdiagonalPattern(first), `${formula} blocks`);
  close(form, first, formula, TOLERANCE);
  close(rotation, second, formula, TOLERANCE, 1);
}

it("matches scipy's schur and hessenberg", () => {
  referenceCases("matrix-schur-reference.json", isCase).forEach(checkReference);
});

it("takes the sign of a −0 diagonal difference as + in a 2×2 block, as the LAPACK scipy links does", () => {
  // A formula reads −0.0 as 0, so the rule is reached here directly with the matrix the fixture writes.
  const reference = referenceCases("matrix-schur-reference.json", isCase).find(({ formula }) => formula === "=MSCHUR({-0.0,-1.25;-0.17,0.0})");
  assert.ok(reference !== undefined);
  const schur = realSchur([
    [-0, -1.25],
    [-0.17, 0],
  ]);
  assert.ok(!(schur instanceof SpreadsheetError));
  close(schur.t, reference.first, "T", TOLERANCE);
  close(schur.z, reference.second, "Z", TOLERANCE, 1);
});

it("answers a matrix of side one or two as scipy does", () => {
  assert.deepEqual(parts("=MSCHUR(5)"), [[[5]], [[1]]]);
  assert.deepEqual(parts("=MHESS(-2)"), [[[-2]], [[1]]]);
  assert.deepEqual(parts("=MHESS({1,2;3,4})"), [
    [
      [1, 2],
      [3, 4],
    ],
    identity(2),
  ]);
});

it("answers one part when asked, in any case", () => {
  assert.deepEqual(matrix(spilledBeside('=MSCHUR({0,-1;1,0},"t")', [[]])), [
    [0, -1],
    [1, 0],
  ]);
  assert.deepEqual(matrix(spilledBeside('=MSCHUR({0,-1;1,0},"Z")', [[]])), identity(2));
  const [h, q] = parts("=MHESS({1,2,3;4,5,6;7,8,10})");
  assert.deepEqual(matrix(spilledBeside('=MHESS({1,2,3;4,5,6;7,8,10},"h")', [[]])), h);
  assert.deepEqual(matrix(spilledBeside('=MHESS({1,2,3;4,5,6;7,8,10},"Q")', [[]])), q);
});

it("answers #VALUE! for a matrix that is not square, a part it does not have or text, and #NUM! past the largest number", () => {
  expectAll([
    ["=MSCHUR({1,2,3;4,5,6})", "#VALUE!"],
    ["=MHESS({1;2})", "#VALUE!"],
    ['=MSCHUR({1,2;3,4},"Q")', "#VALUE!"],
    ['=MHESS({1,2;3,4},"T")', "#VALUE!"],
    ["=MHESS({1,2;3,4},1)", "#VALUE!"],
    ['=MSCHUR({1,"a";3,4})', "#VALUE!"],
    ["=MSCHUR({1E308,1E308;1E308,1E308})", "#NUM!"],
    ["=MHESS({1E308,1E308,1E308;1E308,1E308,1E308;1E308,1E308,1E308})", "#NUM!"],
  ]);
});

/** A random square matrix: dense, integer, sparse (isolating eigenvalues) or with a repeated eigenvalue. */
function randomMatrix(random: Random): Matrix {
  const n = 1 + Math.floor(random() * MAX_SIDE);
  const kind = pick(random, ["dense", "integer", "sparse", "jordan"] as const);
  const entry = (i: number, j: number): number => {
    const whole = Math.round((random() * 2 - 1) * ENTRY_RANGE);
    if (kind === "dense") return random() * 2 - 1;
    if (kind === "sparse") return random() < SPARSE_SHARE ? whole : 0;
    if (kind === "jordan") return i === j ? 2 : j === i + 1 ? 1 : 0;
    return whole;
  };
  return Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_cell, j) => entry(i, j)));
}

it("keeps A = Z·T·Zᵀ and A = Q·H·Qᵀ with orthogonal factors on generated matrices", () => {
  forTrials(SEED, TRIALS, (random) => {
    const a = randomMatrix(random);
    ["MSCHUR", "MHESS"].forEach((name) => {
      const formula = `=${name}(${literal(a)})`;
      const [form, rotation] = parts(formula);
      checkProperties(`${formula} (seed ${SEED})`, a, form, rotation);
    });
  });
});
