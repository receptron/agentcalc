// POLYFIT, POLYVAL, POLYROOTS, POLYDER and POLYINT, which Excel and Google Sheets do not have. Checked
// against numpy.polynomial.polynomial (the fixture written by tests/tools/generate_polynomial_reference.py),
// the argument rules both ways, and generated polynomials against properties that need no reference: each
// root is a zero of the polynomial, the roots rebuild the coefficients, the derivative of the integral is
// the polynomial, a fit through as many points as coefficients passes through them, and the eigenvalues of
// a matrix sum to its trace. Generated cases print their seed; rerun one with POLYNOMIAL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import { parseComplex } from "../../src/engine/functions/complexText.ts";
import type { Complex } from "../../src/engine/functions/complexNumber.ts";
import { generalEigenvalues } from "../../src/engine/functions/general-eigen-math.ts";
import { polynomialAt, polynomialDerivative, polynomialFit, polynomialIntegral, polynomialRoots, trimmed } from "../../src/engine/functions/polynomial-math.ts";
import { isSpreadsheetErrorValue, NUM_ERROR as NUM_ERROR_VALUE } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";

const NUM_ERROR = "#NUM!";
const NA_ERROR = "#N/A";
const VALUE_ERROR = "#VALUE!";
const GENERATED_CASES = 200;
const MAX_DEGREE = 12;
// Rounding allowed against a case's own scale, as a multiple of ε, in the generated properties.
const ROUNDING = 1024;

interface ReferenceCase {
  formula: string;
  expected: [number, number][];
  tolerance: number;
  fitted?: { x: number[]; values: number[]; tolerance: number };
}

const isReferenceCase = (value: unknown): value is ReferenceCase =>
  typeof value === "object" &&
  value !== null &&
  typeof Reflect.get(value, "formula") === "string" &&
  typeof Reflect.get(value, "tolerance") === "number" &&
  Array.isArray(Reflect.get(value, "expected"));

/** A cell of an answer as a complex number: a number, or complex text as the IM functions write it. */
function complexOf(cell: CellValue): Complex {
  if (typeof cell === "number") return { re: cell, im: 0 };
  const read = typeof cell === "string" ? parseComplex(cell, (text) => (text.trim() === "" ? null : Number(text))) : null;
  assert.ok(read !== null, `not a number or complex text: ${JSON.stringify(cell)}`);
  return read.value;
}

const distance = (left: Complex, right: Complex): number => Math.hypot(left.re - right.re, left.im - right.im);

describe("against numpy.polynomial.polynomial", () => {
  it("answers every case of the fixture", () => {
    referenceCases("polynomial-reference.json", isReferenceCase).forEach(({ formula, expected, tolerance, fitted }) => {
      const answer = spilledBeside(formula, [[0]])
        .flat()
        .map(complexOf);
      assert.equal(answer.length, expected.length, `${formula}: ${JSON.stringify(answer)}`);
      answer.forEach((value, index) => {
        const [re = 0, im = 0] = expected[index] ?? [];
        const off = distance(value, { re, im });
        assert.ok(off <= tolerance, `${formula} [${index}]: ${JSON.stringify(value)} is off by ${off}, allowed ${tolerance}`);
      });
      if (fitted === undefined) return;
      const coefficients = answer.map(({ re }) => re);
      fitted.x.forEach((x, index) => {
        const off = Math.abs(polynomialAt(coefficients, x) - (fitted.values[index] ?? 0));
        assert.ok(off <= fitted.tolerance, `${formula} at ${x}: off by ${off}, allowed ${fitted.tolerance}`);
      });
    });
  });
});

describe("the layout and the complex text form", () => {
  it("lays coefficients and roots out along the series they came from", () => {
    assert.deepEqual(spilledBeside("=POLYROOTS(A1:A3)", [[6], [-5], [1]]), [[2], [3]]);
    assert.deepEqual(spilledBeside("=POLYROOTS(A1:C1)", [[6, -5, 1]]), [[2, 3]]);
    assert.deepEqual(spilledBeside("=POLYDER(A1:A3)", [[1], [2], [3]]), [[2], [6]]);
    assert.deepEqual(spilledBeside("=POLYINT(A1:C1)", [[1, 2, 3]]), [[0, 1, 1, 1]]);
    assert.deepEqual(
      spilledBeside("=POLYFIT(A1:A3,B1:B3,1)", [
        [0, 1],
        [1, 3],
        [2, 5],
      ]).map((row) => row.map((value) => Math.round(Number(value) * 1e12) / 1e12)),
      [[1], [2]],
    );
  });

  it("writes a complex root as the IM functions write one, and they read it back", () => {
    assert.deepEqual(spilledBeside("=POLYROOTS({5,-4,1})", [[0]]), [["2-i", "2+i"]]);
    assert.deepEqual(spilledBeside("=POLYROOTS({1,0,1})", [[0]]), [["-i", "i"]]);
    assert.equal(formulaValue("=IMAGINARY(INDEX(POLYROOTS({5,-4,1}),2))"), 1);
    assert.equal(formulaValue("=IMREAL(INDEX(POLYROOTS({5,-4,1}),1))"), 2);
  });

  it("answers each x of a range or array in its place", () => {
    assert.equal(formulaValue("=POLYVAL(2,{1,2,3})"), 17);
    assert.deepEqual(spilledBeside("=POLYVAL({1,2;3,4},{1,1})", [[0]]), [
      [2, 3],
      [4, 5],
    ]);
    assert.deepEqual(spilledBeside("=POLYVAL(A1:A3,{0,0,1})", [[1], [-2], [3]]), [[1], [4], [9]]);
    assert.deepEqual(spilledBeside('=POLYVAL({1,#N/A,"x"},{1,1})', [[0]]), [[2, NA_ERROR, VALUE_ERROR]]);
  });

  it("evaluates a fit at its own points", () => {
    assert.deepEqual(
      spilledBeside("=ROUND(POLYVAL(A1:A4,POLYFIT(A1:A4,B1:B4,2)),9)", [
        [1, 1],
        [2, 4],
        [3, 9],
        [4, 16],
      ]),
      [[1], [4], [9], [16]],
    );
  });
});

describe("the arguments", () => {
  it("trims trailing zero coefficients before finding roots, as numpy does", () => {
    assert.deepEqual(spilledBeside("=POLYROOTS({6,-5,1,0,0})", [[0]]), [[2, 3]]);
    assert.deepEqual(spilledBeside("=POLYROOTS({4,2,0})", [[0]]), [[-2]]);
    assert.equal(formulaValue("=POLYROOTS({0,0,0})"), NUM_ERROR);
    assert.equal(formulaValue("=POLYROOTS(7)"), NA_ERROR);
    assert.equal(formulaValue("=POLYROOTS({7,0})"), NA_ERROR);
  });

  it("refuses x and y of different lengths, and weights of another length, as #N/A", () => {
    assert.equal(formulaValue("=POLYFIT({1,2,3},{1,2},1)"), NA_ERROR);
    assert.equal(formulaValue("=POLYFIT({1,2,3},{1,2,3},1,{1,1})"), NA_ERROR);
  });

  it("refuses a degree or m that is negative or not whole, and extra constants", () => {
    ["=POLYFIT({1,2,3},{1,2,3},-1)", "=POLYFIT({1,2,3},{1,2,3},1.5)"].forEach((formula) => assert.equal(formulaValue(formula), NUM_ERROR, formula));
    ["=POLYDER({1,2},-1)", "=POLYDER({1,2},0.5)", "=POLYINT({1,2},-1)", "=POLYINT({1,2},1.5)", "=POLYINT({1,2},1,{1,2})", "=POLYINT({1,2},0,1)"].forEach(
      (formula) => assert.equal(formulaValue(formula), NUM_ERROR, formula),
    );
    assert.deepEqual(
      spilledBeside("=POLYFIT({1,1,2},{1,2,3},1)", [[0]])
        .flat()
        .map((value) => Math.round(Number(value) * 1e9) / 1e9 + 0),
      [0, 1.5],
    );
  });

  it("reads a degree 0 fit as the mean (weighted by w², as numpy's w multiplies each row), and m 0 as the coefficients themselves", () => {
    assert.equal(formulaValue("=ROUND(POLYFIT({1,2,3},{1,2,6},0),12)"), 3);
    assert.equal(formulaValue("=ROUND(POLYFIT({1,2,3},{1,2,6},0,{1,1,2}),12)"), 4.5);
    assert.deepEqual(spilledBeside("=POLYDER({1,2,3},0)", [[0]]), [[1, 2, 3]]);
    assert.deepEqual(spilledBeside("=POLYINT({1,2,3},0)", [[0]]), [[1, 2, 3]]);
    assert.deepEqual(spilledBeside("=POLYDER({1,2,3},3)", [[0]]), [[0]]);
    assert.deepEqual(spilledBeside("=POLYINT({0},2,{3,4})", [[0]]), [[4, 3]]);
  });

  it("refuses a blank, text and logical values in a series, and answers an error cell", () => {
    assert.deepEqual(spilledBeside("=POLYROOTS(A1:A3)", [[1], [""], [1]]), [[VALUE_ERROR]]);
    assert.deepEqual(spilledBeside("=POLYDER(A1:A3)", [[1], ["x"], [1]]), [[VALUE_ERROR]]);
    assert.deepEqual(spilledBeside("=POLYVAL(2,A1:A3)", [[1], [true], [1]]), [[VALUE_ERROR]]);
    assert.equal(formulaValue("=POLYROOTS({1,#DIV/0!,1})"), "#DIV/0!");
    assert.equal(formulaValue("=POLYFIT({1,2},{1,#N/A},1)"), NA_ERROR);
    assert.equal(formulaValue('=POLYFIT({1,2},{1,2},"x")'), VALUE_ERROR);
    assert.deepEqual(
      spilledBeside("=POLYROOTS(A1:B2)", [
        [1, 2],
        [3, 4],
      ]),
      [[VALUE_ERROR]],
    );
  });

  it("answers #NUM! past the largest number", () => {
    assert.equal(formulaValue("=POLYVAL(1E200,{0,0,1})"), NUM_ERROR);
    assert.equal(formulaValue("=POLYDER({1,1E308,1E308},1)"), NUM_ERROR);
    assert.equal(formulaValue("=POLYROOTS({1E308,1E-308})"), NUM_ERROR);
    // The companion matrix overflows to Infinity; numpy 2.5.2's eigvals raises "Array must not contain infs".
    assert.equal(formulaValue("=POLYROOTS({1E-300,1E300,1E300,1E-300})"), NUM_ERROR);
    assert.equal(
      generalEigenvalues([
        [Infinity, 0],
        [0, 1],
      ]),
      NUM_ERROR_VALUE,
    );
  });
});

const ZERO: Complex = { re: 0, im: 0 };

/** The polynomial `product` times (x − root), lowest degree first: each term the one below less root times itself. */
const timesFactor = (product: readonly Complex[], root: Complex): Complex[] =>
  Array.from({ length: product.length + 1 }, (_, power) => {
    const lower = product[power - 1] ?? ZERO;
    const same = product[power] ?? ZERO;
    return { re: lower.re - (root.re * same.re - root.im * same.im), im: lower.im - (root.re * same.im + root.im * same.re) };
  });

/** The coefficients of c_n·Π(x − rᵢ), lowest degree first, multiplied out in complex arithmetic. */
const rebuilt = (roots: readonly Complex[], leading: number): Complex[] => roots.reduce<Complex[]>(timesFactor, [{ re: leading, im: 0 }]);

const randomCoefficients = (random: Random, degree: number): number[] =>
  Array.from({ length: degree + 1 }, (_, power) => {
    const value = Math.round((random() * 20 - 10) * 1e4) / 1e4;
    return power === degree && Math.abs(value) < 1 ? 1 + value : value;
  });

const norm = (values: readonly number[]): number => Math.hypot(...values);

function checkRoots(random: Random, label: string): void {
  const degree = 1 + Math.floor(random() * MAX_DEGREE);
  const c = randomCoefficients(random, degree);
  const roots = polynomialRoots(c);
  assert.ok(!isSpreadsheetErrorValue(roots), label);
  assert.equal(roots.length, degree, label);
  roots.slice(1).forEach((root, index) => {
    const before = roots[index] ?? root;
    assert.ok(before.re < root.re || (before.re === root.re && before.im <= root.im), `${label}: sorted`);
  });
  const product = rebuilt(roots, c[degree] ?? 1);
  const off = Math.max(...product.map((term, power) => Math.hypot(term.re - (c[power] ?? 0), term.im)));
  assert.ok(off <= ROUNDING * Number.EPSILON * norm(c) * degree, `${label}: ${JSON.stringify(c)} rebuilds off by ${off}`);
}

function checkCalculus(random: Random, label: string): void {
  const c = randomCoefficients(random, Math.floor(random() * MAX_DEGREE));
  const m = Math.floor(random() * 4);
  const constants = Array.from({ length: Math.floor(random() * (m + 1)) }, () => random() * 10 - 5);
  const integral = polynomialIntegral(c, m, constants);
  assert.ok(!isSpreadsheetErrorValue(integral), label);
  assert.equal(integral.length, c.length === 1 && c[0] === 0 ? 1 : c.length + m, label);
  const back = polynomialDerivative(integral, m);
  assert.ok(!isSpreadsheetErrorValue(back), label);
  c.forEach((value, power) => assert.ok(Math.abs((back[power] ?? 0) - value) <= ROUNDING * Number.EPSILON * Math.abs(value), `${label}: ${power}`));
}

function checkFit(random: Random, label: string): void {
  const degree = Math.floor(random() * 5);
  const truth = randomCoefficients(random, degree);
  const n = degree + 1 + Math.floor(random() * 20);
  const xs = Array.from({ length: n }, (_, i) => -2 + (4 * (i + random() * 0.5)) / n);
  const ys = xs.map((x) => polynomialAt(truth, x));
  const fit = polynomialFit({ xs, ys }, degree);
  assert.ok(!isSpreadsheetErrorValue(fit), label);
  const scale = Math.max(1, ...ys.map(Math.abs));
  xs.forEach((x, i) => assert.ok(Math.abs(polynomialAt(fit, x) - (ys[i] ?? 0)) <= ROUNDING * Number.EPSILON * scale * n, `${label}: at ${x}`));
}

function checkEigenvalues(random: Random, label: string): void {
  const size = 1 + Math.floor(random() * 8);
  const matrix = Array.from({ length: size }, () => Array.from({ length: size }, () => Math.round((random() * 20 - 10) * 100) / 100));
  const values = generalEigenvalues(matrix);
  assert.ok(!isSpreadsheetErrorValue(values), label);
  const scale = Math.max(1, norm(matrix.flat()));
  const trace = matrix.reduce((sum, row, i) => sum + (row[i] ?? 0), 0);
  const sum = values.reduce((total, value) => ({ re: total.re + value.re, im: total.im + value.im }), { re: 0, im: 0 });
  assert.ok(Math.abs(sum.re - trace) <= ROUNDING * Number.EPSILON * scale * size && Math.abs(sum.im) <= ROUNDING * Number.EPSILON * scale * size, label);
  values
    .filter((value) => value.im !== 0)
    .forEach((value) =>
      assert.ok(
        values.some((other) => other.re === value.re && other.im === -value.im),
        `${label}: conjugate`,
      ),
    );
}

const CHECKS = [checkRoots, checkCalculus, checkFit, checkEigenvalues];

describe("generated polynomials and matrices", () => {
  const baseSeed = Number(process.env["POLYNOMIAL_SEED"] ?? Date.now() % 1_000_000);

  it(`root, integrate, fit and find eigenvalues as the properties say (seed ${baseSeed})`, () => {
    console.log(`polynomial seed ${baseSeed}`);
    Array.from({ length: GENERATED_CASES }, (_, offset) => baseSeed + offset).forEach((seed) => {
      const random = seededRandom(seed);
      CHECKS.forEach((check) => check(random, `seed ${seed} ${check.name}`));
    });
  });
});

describe("the general eigenvalues", () => {
  it("answers numpy's sorted eigenvalues of small matrices", () => {
    assert.deepEqual(
      generalEigenvalues([
        [0, 1],
        [-1, 0],
      ]),
      [
        { re: 0, im: -1 },
        { re: 0, im: 1 },
      ],
    );
    assert.deepEqual(generalEigenvalues([[2]]), [{ re: 2, im: 0 }]);
    assert.deepEqual(
      generalEigenvalues([
        [0, 0],
        [0, 0],
      ]),
      [
        { re: 0, im: 0 },
        { re: 0, im: 0 },
      ],
    );
    assert.deepEqual(
      generalEigenvalues([
        [1, 2],
        [0, 3],
      ]),
      [
        { re: 1, im: 0 },
        { re: 3, im: 0 },
      ],
    );
  });

  it("scales only a matrix outside geev's range, so a small eigenvalue beside a large one survives as in numpy", () => {
    // numpy 2.5.2: eigvals([[1e200,0],[0,1e-200]]) is 1e200, 1e-200; eigvals([[1e300,0],[0,1e-300]]) is 1e300, 0.
    assert.deepEqual(
      generalEigenvalues([
        [1e200, 0],
        [0, 1e-200],
      ]),
      [
        { re: 1e-200, im: 0 },
        { re: 1e200, im: 0 },
      ],
    );
    assert.deepEqual(
      generalEigenvalues([
        [1e300, 0],
        [0, 1e-300],
      ]),
      [
        { re: 0, im: 0 },
        { re: 1e300, im: 0 },
      ],
    );
  });

  it("answers #NUM! when the QR iteration does not settle in the steps it is given", () => {
    const cycle = [
      [0, 1, 0],
      [0, 0, 1],
      [1, 0, 0],
    ];
    assert.equal(generalEigenvalues(cycle, 0), NUM_ERROR_VALUE);
    assert.ok(!isSpreadsheetErrorValue(generalEigenvalues(cycle)));
  });

  it("keeps a multiple root to about half the digits, as numpy's docs warn", () => {
    const roots = polynomialRoots([1, -3, 3, -1]);
    assert.ok(!isSpreadsheetErrorValue(roots));
    roots.forEach((root) => assert.ok(distance(root, { re: 1, im: 0 }) < Math.cbrt(Number.EPSILON) * 10, JSON.stringify(root)));
    assert.deepEqual(trimmed([0, 0]), [0]);
  });
});
