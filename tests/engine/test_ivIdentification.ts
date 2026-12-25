// IV2SLS answers #NUM! where its instruments exactly do not identify every coefficient (#663): Z of deficient column
// rank, or ZᵀX of rank below X's width, decided from the data read exactly, though the doubles' projection rounds to a
// full-rank design. The property suite checks the decision against determinants of the integer Gram matrices.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isExactlyIdentified, type IvDesign } from "../../src/engine/functions/iv-identification-math.ts";
import { ivSummary } from "../../src/engine/functions/iv2sls-math.ts";
import type { PanelCovariance } from "../../src/engine/functions/full-rank-fit-math.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { spilledBlockBeside } from "./formulaAnswers.ts";

const BIG = 2 ** 54;
// x's entries sum to 0 exactly, but BIG + 1 rounds to BIG, so the doubles' ZᵀX is −1 rather than 0.
const ISSUE_ROWS = [
  [1, BIG, 1],
  [2, 1, 1],
  [3, -BIG, 1],
  [4, -1, 1],
];
const COVARIANCES = ['"unadjusted"', '"robust"', '"clustered",D1:D4'];
const PAST_BUDGET_ROWS = 100_000;
const PROPERTY_CASES = 400;
const PROPERTY_SEED = 663;
const LCG = { multiplier: 1103515245, increment: 12345, modulus: 2 ** 31 };

const ivFormula = (covariance: string): string => `=IV2SLS(A1:A4,,B1:B4,C1:C4,FALSE,FALSE,${covariance})`;

describe("IV2SLS with instruments that exactly do not identify the fit (#663)", () => {
  it("answers #NUM! for an instrument exactly uncorrelated with x under every covariance", () => {
    const rows = ISSUE_ROWS.map((row, i) => [...row, i % 2]);
    COVARIANCES.forEach((covariance) => assert.deepEqual(spilledBlockBeside(ivFormula(covariance), rows), [["#NUM!"]], covariance));
  });

  it("still fits where ZᵀX is exactly nonzero, though the doubles round the same way", () => {
    const rows = ISSUE_ROWS.map(([y, x, z]) => [y ?? 0, x === -1 ? -2 : (x ?? 0), z ?? 0]);
    const [, endogenous] = spilledBlockBeside(ivFormula('"robust"'), rows);
    assert.equal(typeof endogenous?.[1], "number");
  });

  it("answers #NUM! with a constant, where neither it nor the instrument is correlated with x", () => {
    const ones = [1, 1, 1, 1];
    const data = {
      ys: [1, 2, 3, 4],
      exog: [ones],
      endog: [[BIG, 1, -BIG, -1]],
      instruments: [[1, 0, 1, 0]],
      withConstant: true,
      yName: "y",
      names: ["c", "x"],
    };
    const type: PanelCovariance = { kind: "robust" };
    assert.equal(ivSummary(data, type), NUM_ERROR);
  });
});

describe("isExactlyIdentified", () => {
  const issue: IvDesign = { exog: [], endog: [[BIG, 1, -BIG, -1]], instruments: [[1, 1, 1, 1]] };

  it("is false where ZᵀX is exactly 0 and true where it is not", () => {
    assert.equal(isExactlyIdentified(issue), false);
    assert.equal(isExactlyIdentified({ ...issue, endog: [[BIG, 1, -BIG, -2]] }), true);
  });

  it("is false where the instruments are exactly collinear, and where an endogenous column is all 0", () => {
    // Over-identified, ZᵀX = [1, 2] has full rank 1; only Z's own rank shows the collinearity.
    assert.equal(
      isExactlyIdentified({
        exog: [],
        endog: [[1, 0, 0]],
        instruments: [
          [1, 2, 3],
          [2, 4, 6],
        ],
      }),
      false,
    );
    assert.equal(
      isExactlyIdentified({
        exog: [],
        endog: [[1, 0, 0]],
        instruments: [
          [1, 2, 3],
          [2, 4, 7],
        ],
      }),
      true,
    );
    assert.equal(isExactlyIdentified({ exog: [], endog: [[0, 0, 0]], instruments: [[1, 2, 3]] }), false);
  });

  it("is false with no rows, true with no columns, and reads powers of two outside the doubles' normal range exactly", () => {
    assert.equal(isExactlyIdentified({ exog: [], endog: [[]], instruments: [[]] }), false);
    assert.equal(isExactlyIdentified({ exog: [], endog: [], instruments: [] }), true);
    const tiny = 2 ** -1074;
    assert.equal(isExactlyIdentified({ exog: [], endog: [[2 ** 1000, tiny, -(2 ** 1000), -tiny]], instruments: [[1, 1, 1, 1]] }), false);
    assert.equal(isExactlyIdentified({ exog: [], endog: [[2 ** 1000, tiny, -(2 ** 1000), 0]], instruments: [[1, 1, 1, 1]] }), true);
  });

  it("is null past the work budget", () => {
    const wide = Array.from({ length: PAST_BUDGET_ROWS }, (_, i) => (i % 2 === 0 ? 1e300 : 1e-300));
    assert.equal(isExactlyIdentified({ exog: [wide], endog: [wide], instruments: [wide] }), null);
  });
});

/** The determinant of a small integer matrix, by cofactors. */
function determinant(matrix: readonly (readonly bigint[])[]): bigint {
  if (matrix.length === 0) return 1n;
  const [top = [], ...rest] = matrix;
  return top.reduce((sum, entry, j) => {
    const minor = rest.map((row) => row.filter((_, c) => c !== j));
    return sum + (j % 2 === 0 ? 1n : -1n) * entry * determinant(minor);
  }, 0n);
}

const gram = (left: readonly (readonly bigint[])[], right: readonly (readonly bigint[])[]): bigint[][] =>
  left.map((a) => right.map((b) => a.reduce((sum, value, i) => sum + value * (b[i] ?? 0n), 0n)));

/** Identification by determinants: ZᵀZ nonsingular and (ZᵀX)ᵀ(ZᵀX) nonsingular. */
function identifiedByDeterminants(design: IvDesign): boolean {
  const whole = (columns: readonly (readonly number[])[]): bigint[][] => columns.map((column) => column.map((value) => BigInt(value)));
  const [z, x] = [whole([...design.exog, ...design.instruments]), whole([...design.exog, ...design.endog])];
  const cross = gram(z, x);
  const transposed = x.map((_, j) => cross.map((row) => row[j] ?? 0n));
  return determinant(gram(z, z)) !== 0n && determinant(gram(transposed, transposed)) !== 0n;
}

describe("isExactlyIdentified against determinants over generated integer designs", () => {
  it(`agrees on every case (seed ${PROPERTY_SEED})`, () => {
    const state = { seed: PROPERTY_SEED };
    const next = (choices: readonly number[]): number => {
      state.seed = (state.seed * LCG.multiplier + LCG.increment) % LCG.modulus;
      return choices[state.seed % choices.length] ?? 0;
    };
    const entries = [BIG, -BIG, 2 ** 53, 1, -1, 0, 2];
    Array.from({ length: PROPERTY_CASES }).forEach((_, index) => {
      const rows = next([3, 4, 5]);
      const column = (): number[] => Array.from({ length: rows }, () => next(entries));
      const design: IvDesign = {
        exog: next([0, 1]) === 1 ? [column()] : [],
        endog: Array.from({ length: next([1, 2]) }, column),
        instruments: Array.from({ length: next([1, 2]) }, column),
      };
      assert.equal(isExactlyIdentified(design), identifiedByDeterminants(design), `case ${index}: ${JSON.stringify(design)}`);
    });
  });
});
