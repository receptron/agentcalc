// B held as LDLᵀ factors and changed by rank-one terms as Kraft's SLSQP keeps its BFGS matrix (ldl-factor-math.ts):
// the factors multiply back to B, an update to B + σ·z·zᵀ, a downdate stays positive definite, and malformed input is
// an error. The generated cases print their seed; rerun one with LDL_FACTOR_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  choleskyLower,
  factorDiagonal,
  factorTimes,
  identityFactor,
  ldlFactored,
  rankOneUpdated,
  type LdlFactor,
} from "../../src/engine/functions/ldl-factor-math.ts";
import type { Matrix } from "../../src/engine/functions/matrix-math.ts";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { forTrials, type Random } from "./seededRandom.ts";

// Factors and the matrix they stand for agree to this share of its largest entry: rounding only.
const AGREEMENT = 1e-10;
const TRIALS = 200;
const MAX_SIZE = 5;
const LARGE_SIGMA = 1e3;
const SMALL_SIGMA = 1e-3;
const seed = Number(process.env["LDL_FACTOR_SEED"] ?? Date.now() % 1_000_000);

const unit = (size: number, at: number): number[] => Array.from({ length: size }, (_, k) => (k === at ? 1 : 0));

/** The matrix the factors stand for, column by column. */
const dense = (factor: LdlFactor): Matrix => {
  const columns = factor.diagonal.map((_, at) => factorTimes(factor, unit(factor.diagonal.length, at)));
  return columns.map((_, i) => columns.map((column) => column[i] ?? 0));
};

function assertClose(actual: Matrix, expected: Matrix): void {
  const scale = Math.max(1, ...expected.flat().map(Math.abs));
  expected.forEach((row, i) =>
    row.forEach((value, j) => assert.ok(Math.abs((actual[i]?.[j] ?? Number.NaN) - value) <= AGREEMENT * scale, `${i},${j}: ${actual[i]?.[j]} vs ${value}`)),
  );
}

function factorOf(matrix: Matrix): LdlFactor {
  const factor = ldlFactored(matrix);
  assert.ok(!isSpreadsheetErrorValue(factor));
  return factor;
}

const between = (random: Random): number => 2 * random() - 1;

/** M·Mᵀ + n·I for a random M: symmetric positive definite. */
function positiveDefinite(random: Random, size: number): Matrix {
  const m = Array.from({ length: size }, () => Array.from({ length: size }, () => between(random)));
  return m.map((row, i) => m.map((other, j) => row.reduce((sum, value, k) => sum + value * (other[k] ?? 0), i === j ? size : 0)));
}

const plusDyad = (matrix: Matrix, z: number[], sigma: number): Matrix =>
  matrix.map((row, i) => row.map((value, j) => value + sigma * (z[i] ?? 0) * (z[j] ?? 0)));

describe("LDLᵀ factors", () => {
  it("multiply back to the matrix they factor, and give its diagonal", () => {
    const matrix = [
      [4, 2, -2],
      [2, 10, 4],
      [-2, 4, 9],
    ];
    const factor = factorOf(matrix);
    assertClose(dense(factor), matrix);
    assert.deepEqual(factorDiagonal(factor), [4, 10, 9]);
    assert.deepEqual(dense(identityFactor(2)), [
      [1, 0],
      [0, 1],
    ]);
  });

  it("give the Cholesky factor C with C·Cᵀ = B", () => {
    const lower = choleskyLower(
      factorOf([
        [4, 2],
        [2, 5],
      ]),
    );
    assert.deepEqual(lower, [
      [2, 0],
      [1, 2],
    ]);
  });
});

describe("LDLᵀ factors: matrices that have none, and the empty one", () => {
  it("answer #VALUE! for a matrix that is not symmetric or not square, and #NUM! for a zero or non-finite pivot", () => {
    assert.equal(
      ldlFactored([
        [1, 0.5],
        [0, 1],
      ]),
      VALUE_ERROR,
    );
    assert.equal(ldlFactored([[1, 0]]), VALUE_ERROR);
    assert.equal(
      ldlFactored([
        [1, 1],
        [1, 1],
      ]),
      NUM_ERROR,
    );
    assert.equal(ldlFactored([[Number.NaN]]), VALUE_ERROR);
    assert.equal(
      ldlFactored([
        [1e308, -1e308],
        [-1e308, -1e308],
      ]),
      NUM_ERROR,
    );
  });

  it("give no Cholesky factor (#NUM!) where a pivot is not positive or not finite", () => {
    assert.equal(
      choleskyLower(
        factorOf([
          [1, 0],
          [0, -1],
        ]),
      ),
      NUM_ERROR,
    );
    assert.equal(choleskyLower({ lower: [[1]], diagonal: [0] }), NUM_ERROR);
    assert.equal(choleskyLower({ lower: [[1]], diagonal: [Number.NaN] }), NUM_ERROR);
  });

  it("handle no coordinates", () => {
    assert.deepEqual(ldlFactored([]), { lower: [], diagonal: [] });
    assert.deepEqual(choleskyLower(identityFactor(0)), []);
    assert.deepEqual(factorTimes(identityFactor(0), []), []);
    assert.deepEqual(rankOneUpdated(identityFactor(0), [], 1), identityFactor(0));
  });
});

describe(`rank-one updates of LDLᵀ factors (seed ${seed}; rerun with LDL_FACTOR_SEED=${seed})`, () => {
  it("give the factors of B + σ·z·zᵀ, for small σ and large", () => {
    forTrials(seed, TRIALS, (random) => {
      const size = 1 + Math.floor(random() * MAX_SIZE);
      const matrix = positiveDefinite(random, size);
      const z = Array.from({ length: size }, () => between(random));
      [SMALL_SIGMA, random(), LARGE_SIGMA].forEach((sigma) => assertClose(dense(rankOneUpdated(factorOf(matrix), z, sigma)), plusDyad(matrix, z, sigma)));
    });
  });

  it("undo an update with the opposite σ (a downdate that stays positive definite)", () => {
    forTrials(seed + 1, TRIALS, (random) => {
      const size = 1 + Math.floor(random() * MAX_SIZE);
      const matrix = positiveDefinite(random, size);
      const z = Array.from({ length: size }, () => between(random));
      const sigma = 1 + random();
      assertClose(dense(rankOneUpdated(factorOf(plusDyad(matrix, z, sigma)), z, -sigma)), matrix);
    });
  });

  it("leave the factors where σ is 0 and change nothing it was given", () => {
    const factor = factorOf([
      [4, 2],
      [2, 5],
    ]);
    const before = JSON.stringify(factor);
    const z = [1, -1];
    assert.equal(rankOneUpdated(factor, z, 0), factor);
    rankOneUpdated(factor, z, 2);
    rankOneUpdated(factor, z, -0.5);
    assert.equal(JSON.stringify(factor), before);
    assert.deepEqual(z, [1, -1]);
  });

  it("keep every pivot positive where a downdate would leave B indefinite, as slsqp.c does", () => {
    const downdated = rankOneUpdated(identityFactor(2), [1, 1], -2);
    downdated.diagonal.forEach((pivot) => assert.ok(pivot > 0, String(downdated.diagonal)));
  });
});
