// MSQRTM, MLOGM and MPOLAR against scipy.linalg's sqrtm, logm and polar via tests/tools/generate_matrix_root_reference.py,
// then the identities every answer keeps on generated matrices.
// Rerun the printed seed with MATRIX_ROOT_SEED=<seed> node --import tsx --test tests/engine/test_matrixRoot.ts.

import assert from "node:assert/strict";
import { it } from "node:test";
import { transpose } from "../../src/engine/functions/linear-algebra-math.ts";
import { matrixExponential } from "../../src/engine/functions/matrix-function-math.ts";
import { identity, multiply, type Matrix } from "../../src/engine/functions/matrix-math.ts";
import { matrixLogarithm, matrixSquareRoot } from "../../src/engine/functions/matrix-root-log-math.ts";
import { polarDecomposition, POLAR_SIDES } from "../../src/engine/functions/polar-math.ts";
import { expectAll, formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

// The worst case lies within a few hundred ε of scipy relative to the answer's largest entry; scipy's own logm
// is the less exact of the two there (log of a 1×1 matrix).
const TOLERANCE = 1e-12;
// Squaring a root, exponentiating a logarithm and multiplying the polar factors back add their own rounding,
// growing with the matrix's departure from normality.
const PROPERTY_TOLERANCE = 1e-9;
const SEED = Number(process.env["MATRIX_ROOT_SEED"] ?? Date.now());
const TRIALS = 40;
const MAX_SIDE = 6;
const NUM = "#NUM!";

interface ReferenceCase {
  formula: string;
  expected: Matrix | typeof NUM;
  unique?: boolean;
}

const isMatrix = (value: unknown): value is Matrix =>
  Array.isArray(value) && value.every((row: unknown) => Array.isArray(row) && row.every((cell: unknown) => typeof cell === "number"));

const isCase = (value: unknown): value is ReferenceCase =>
  typeof value === "object" &&
  value !== null &&
  "formula" in value &&
  typeof value.formula === "string" &&
  "expected" in value &&
  (value.expected === NUM || isMatrix(value.expected));

function matrix(value: unknown, label = ""): Matrix {
  assert.ok(isMatrix(value), `${label} ${JSON.stringify(value)}`);
  return value;
}

const product = (a: Matrix, b: Matrix): Matrix => matrix(multiply(a, b));
const literal = (a: Matrix): string => "{" + a.map((row) => row.join(",")).join(";") + "}";
const inputOf = (formula: string): Matrix =>
  formula
    .slice(formula.indexOf("{") + 1, formula.indexOf("}"))
    .split(";")
    .map((row) => row.split(",").map(Number));
/** The largest magnitude, 1 for a zero matrix: the scale an answer's error is measured against. */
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

/** A polar U that is not unique (A without full rank) must still give back A with the unique P. */
function checkPolarU(formula: string): void {
  const a = inputOf(formula);
  const u = matrix(spilledBeside(formula, [[]]), formula);
  const p = matrix(spilledBeside(formula.replace('"U"', '"P"'), [[]]), formula);
  const left = formula.includes('"left"');
  close(left ? product(p, u) : product(u, p), a, `${formula} reassembles`, PROPERTY_TOLERANCE, largest(a));
}

function checkReference({ formula, expected, unique }: ReferenceCase): void {
  if (expected === NUM) assert.equal(formulaValue(formula), NUM, formula);
  else if (unique === false) checkPolarU(formula);
  else close(matrix(spilledBeside(formula, [[]]), formula), expected, formula, TOLERANCE);
}

it("matches scipy's sqrtm, logm and polar, and answers #NUM! where sqrtm or logm is complex or not finite", () => {
  referenceCases("matrix-root-reference.json", isCase).forEach(checkReference);
});

it("answers #NUM! for the logarithm of a singular matrix, which scipy answers with finite numbers that are not one", () => {
  expectAll([
    ["=MLOGM({0,0;0,0})", NUM],
    ["=MLOGM({1,2;2,4})", NUM],
    ["=MLOGM({0,1;0,0})", NUM],
    ["=MLOGM(0)", NUM],
  ]);
});

it("answers the square root of a singular matrix where one exists, and #NUM! for a nilpotent Jordan block", () => {
  // scipy answers infinite entries for diag(0, 0, 1), whose root is itself.
  const diagonal = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 1],
  ];
  assert.deepEqual(matrix(spilledBeside(`=MSQRTM(${literal(diagonal)})`, [[]])), diagonal);
  assert.deepEqual(matrix(spilledBeside("=MSQRTM({0,0;0,0})", [[]])), [
    [0, 0],
    [0, 0],
  ]);
  expectAll([
    ["=MSQRTM({0,1;0,0})", NUM],
    ["=MSQRTM(-1)", NUM],
  ]);
});

it("stacks U above P when no part is asked, as VSTACK stacks them", () => {
  const stacked = spilledBeside("=MPOLAR({0,2;-3,0})", [[]]);
  assert.deepEqual(stacked, [
    [0, 1],
    [-1, 0],
    [3, 0],
    [0, 2],
  ]);
  // Left P of a wide matrix is narrower than U, so VSTACK pads it with #N/A.
  assert.deepEqual(
    spilledBeside('=MPOLAR({3,4},,"left")', [[]]).map((row) => row.map(String)),
    [
      ["0.6", "0.8"],
      ["5", "#N/A"],
    ],
  );
});

it("answers #VALUE! for a matrix that is not square, a part or side it does not have, or text", () => {
  expectAll([
    ["=MSQRTM({1,2,3;4,5,6})", "#VALUE!"],
    ["=MLOGM({1;2})", "#VALUE!"],
    ['=MPOLAR({1,2;3,4},"Q")', "#VALUE!"],
    ['=MPOLAR({1,2;3,4},"U","up")', "#VALUE!"],
    ['=MPOLAR({1,2;3,4},"U",1)', "#VALUE!"],
    ['=MSQRTM({1,"a";3,4})', "#VALUE!"],
  ]);
});

/** A random square matrix with eigenvalues in the right half-plane: shifted, symmetric positive definite, or with
 *  complex pairs, so that both its root and its logarithm are real. */
function randomSquare(random: Random): Matrix {
  const n = 1 + Math.floor(random() * MAX_SIDE);
  const b = Array.from({ length: n }, () => Array.from({ length: n }, () => random() * 2 - 1));
  const kind = pick(random, ["shifted", "gram", "rotation"] as const);
  if (kind === "gram") return product(b, transpose(b)).map((row, i) => row.map((value, j) => value + (i === j ? 1 : 0)));
  if (kind === "shifted") return b.map((row, i) => row.map((value, j) => value + (i === j ? n : 0)));
  return b.map((row, i) => row.map((value, j) => value + (j === i + 1 ? n : j === i - 1 ? -n : j === i ? n : 0)));
}

it("keeps √A·√A = A and e^log(A) = A on generated matrices", () => {
  forTrials(SEED, TRIALS, (random) => {
    const a = randomSquare(random);
    const label = `${literal(a)} (seed ${SEED})`;
    const root = matrix(matrixSquareRoot(a), `sqrt ${label}`);
    close(product(root, root), a, `sqrt ${label}`, PROPERTY_TOLERANCE, largest(a));
    close(matrix(matrixExponential(matrix(matrixLogarithm(a), `log ${label}`)), `exp ${label}`), a, `log ${label}`, PROPERTY_TOLERANCE, largest(a));
  });
});

it("keeps A = U·P or P·U with U's columns or rows orthonormal and P symmetric on generated matrices", () => {
  forTrials(SEED, TRIALS, (random) => {
    const [m, n] = [1 + Math.floor(random() * MAX_SIDE), 1 + Math.floor(random() * MAX_SIDE)];
    const a = Array.from({ length: m }, () => Array.from({ length: n }, () => random() * 2 - 1));
    const side = pick(random, POLAR_SIDES);
    const label = `${literal(a)} ${side} (seed ${SEED})`;
    const polar = polarDecomposition(a, side);
    assert.ok("u" in polar, label);
    close(side === "right" ? product(polar.u, polar.p) : product(polar.p, polar.u), a, label, PROPERTY_TOLERANCE, largest(a));
    const gram = m >= n ? product(transpose(polar.u), polar.u) : product(polar.u, transpose(polar.u));
    close(gram, identity(Math.min(m, n)), `${label} orthonormal`, PROPERTY_TOLERANCE, 1);
    close(transpose(polar.p), polar.p, `${label} symmetric`, PROPERTY_TOLERANCE);
  });
});
