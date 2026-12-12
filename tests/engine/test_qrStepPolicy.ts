// The QR iteration's step budget and exceptional shifts (qr-step-policy.ts), as LAPACK's dlahqr budgets them,
// and the general eigenvalues it lets settle: a matrix that needs more than EISPACK's 30 steps between
// deflations (numpy 2.5.2 solves it), and generated matrices, plain, sparse and companion, that must all settle
// with their eigenvalues summing to the trace and their squares to the trace of the square. Generated cases
// print their seed; rerun one with QR_STEPS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { seededRandom, type Random } from "./seededRandom.ts";
import { generalEigen, generalEigenvalues } from "../../src/engine/functions/general-eigen-math.ts";
import { isExceptionalStep, maxQrSteps } from "../../src/engine/functions/qr-step-policy.ts";
import { isSpreadsheetErrorValue, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";

const EISPACK_STEPS = 30;
const GENERATED_MATRICES = 3000;
const LARGEST_SIZE = 12;
// Rounding allowed against a matrix's own scale, as a multiple of ε, in the generated properties.
const ROUNDING = 4096;

// numpy 2.5.2 eigvals: −14.6943 ± 2.6025i, 1.0295 ± 2.5119i, 1.3498 ± 11.1002i.
const NEEDS_MORE_THAN_EISPACK = [
  [4.6, -0.53, -5.73, -6.59, 1.43, -6.87],
  [-3.5, -6.82, -4.2, -5.66, 7.7, -0.35],
  [0.35, 4.13, -6.73, -6.28, -4.59, 6.07],
  [-4.87, -0.83, 7.04, -2.3, -3.41, -7.3],
  [-9.94, -9.34, -9.71, -2.3, -4.3, -7.47],
  [0.69, -3.49, -2.12, -8.47, 1.86, -9.08],
];

describe("the QR step policy", () => {
  it("allows 30·max(10, n) steps between deflations", () => {
    assert.equal(maxQrSteps(0), 300);
    assert.equal(maxQrSteps(1), 300);
    assert.equal(maxQrSteps(10), 300);
    assert.equal(maxQrSteps(11), 330);
    assert.equal(maxQrSteps(100), 3000);
  });

  it("takes an exceptional shift after every 10 idle steps and at no other count", () => {
    const counts = Array.from({ length: 61 }, (_, steps) => steps);
    assert.deepEqual(
      counts.filter((steps) => isExceptionalStep(steps)),
      [10, 20, 30, 40, 50, 60],
    );
    assert.equal(isExceptionalStep(-10), false);
    assert.equal(isExceptionalStep(10.5), false);
    assert.equal(isExceptionalStep(Number.NaN), false);
  });
});

describe("a matrix that needs more than EISPACK's steps", () => {
  it("settles to numpy's eigenvalues, where EISPACK's 30 steps give up", () => {
    assert.equal(generalEigenvalues(NEEDS_MORE_THAN_EISPACK, EISPACK_STEPS), NUM_ERROR);
    const values = generalEigenvalues(NEEDS_MORE_THAN_EISPACK);
    assert.ok(!isSpreadsheetErrorValue(values));
    const expected = [
      [-14.694302188998353, -2.6024779327060474],
      [-14.694302188998353, 2.6024779327060474],
      [1.029510289748039, -2.5118573601571277],
      [1.029510289748039, 2.5118573601571277],
      [1.3497918992503024, -11.10015664941642],
      [1.3497918992503024, 11.10015664941642],
    ];
    expected.forEach(([re = 0, im = 0], at) => {
      assert.ok(Math.abs((values[at]?.re ?? Number.NaN) - re) < 1e-12 && Math.abs((values[at]?.im ?? Number.NaN) - im) < 1e-12, `value ${at}`);
    });
    assert.ok(!isSpreadsheetErrorValue(generalEigen(NEEDS_MORE_THAN_EISPACK)));
  });
});

/** An entry: often 0, sometimes a small whole number, else two decimals in ±10. */
function entryOf(random: Random): number {
  const draw = random();
  if (draw < 0.15) return 0;
  if (draw < 0.2) return Math.round(random() * 3);
  return Math.round((random() * 20 - 10) * 100) / 100;
}

/** numpy's polycompanion of monic-ish coefficients, turned end for end as polyroots hands it to eigvals. */
function companionOf(coefficients: readonly number[]): number[][] {
  const n = coefficients.length - 1;
  const leading = coefficients[n] ?? 1;
  const rows = Array.from({ length: n }, (_, row) =>
    Array.from({ length: n }, (_c, col) => (col === n - 1 ? -(coefficients[row] ?? 0) / leading : 0) + (row === col + 1 ? 1 : 0)),
  );
  return rows.toReversed().map((cells) => cells.toReversed());
}

function generatedMatrix(random: Random): number[][] {
  const size = 1 + Math.floor(random() * LARGEST_SIZE);
  if (random() < 0.5) return Array.from({ length: size }, () => Array.from({ length: size }, () => entryOf(random)));
  return companionOf([...Array.from({ length: size }, () => entryOf(random)), 1 + random()]);
}

const traceOf = (matrix: readonly (readonly number[])[]): number => matrix.reduce((sum, cells, i) => sum + (cells[i] ?? 0), 0);
const squared = (matrix: readonly (readonly number[])[]): number[][] =>
  matrix.map((cells) => cells.map((_, j) => cells.reduce((sum, value, k) => sum + value * (matrix[k]?.[j] ?? 0), 0)));

function checkSettles(matrix: number[][], label: string): void {
  const values = generalEigenvalues(matrix.map((cells) => [...cells]));
  assert.ok(!isSpreadsheetErrorValue(values), `${label}: ${JSON.stringify(matrix)}`);
  const scale = Math.max(1, ...matrix.flat().map(Math.abs)) * matrix.length;
  const sum = values.reduce((total, { re }) => total + re, 0);
  const squares = values.reduce((total, { re, im }) => total + re * re - im * im, 0);
  const tolerance = ROUNDING * Number.EPSILON * scale;
  assert.ok(Math.abs(sum - traceOf(matrix)) <= tolerance, `${label}: trace`);
  assert.ok(Math.abs(squares - traceOf(squared(matrix))) <= tolerance * scale, `${label}: trace of the square`);
}

describe("generated matrices", () => {
  const seed = Number(process.env["QR_STEPS_SEED"] ?? Date.now() % 1_000_000);
  it(`settle, with the eigenvalues summing to the trace (seed ${seed}; rerun with QR_STEPS_SEED)`, () => {
    console.log(`QR_STEPS_SEED=${seed}`);
    const random = seededRandom(seed);
    Array.from({ length: GENERATED_MATRICES }, (_, at) => at).forEach((at) => checkSettles(generatedMatrix(random), `matrix ${at}`));
  });
});
