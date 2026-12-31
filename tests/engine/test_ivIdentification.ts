// IV2SLS answers #NUM! where its instruments exactly do not identify every coefficient (#663): Z of deficient column
// rank, or ZᵀX of rank below X's width, decided from the data read exactly, though the doubles' projection rounds to a
// full-rank design. The property suite checks the decision against determinants of the integer Gram matrices.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isExactlyIdentified, isIdentificationAffordable, type IvDesign } from "../../src/engine/functions/iv-identification-math.ts";
import { ivInputs } from "../../src/engine/functions/iv-exact-scores-math.ts";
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
const SHAPES = 8;
const LCG = { multiplier: 1664525, increment: 1013904223, range: 2 ** 32 };
const IDENTITY_SIZE = 24;
const BUDGET_ROWS = 26;
const ELIMINATION_PAST_POWER = 300;
const CROSS_PAST_POWER = 500;
const SUMMED_ROWS = 4096;
const SUMMED_POWER = 150;
const WIDE_CROSS_COLUMNS = 300;

/** `count` columns of `rows` rows, column j holding 2^power in row j and 0 elsewhere. */
const unitColumns = (count: number, rows: number, power: number): number[][] =>
  Array.from({ length: count }, (_, j) => Array.from({ length: rows }, (_, i) => (i === j ? 2 ** power : 0)));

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
});

describe("how the IV decisions read their columns", () => {
  it("reads columns a design inherits, and each column field once", () => {
    const issue: IvDesign = { exog: [], endog: [[BIG, 1, -BIG, -1]], instruments: [[1, 1, 1, 1]] };
    assert.equal(isExactlyIdentified(Object.create(issue)), false);
    const reads = { endog: 0 };
    const changing = {
      exog: [],
      instruments: [[1, 1, 1, 1]],
      get endog(): number[][] {
        reads.endog += 1;
        return reads.endog === 1 ? [[BIG, 1, -BIG, -2]] : issue.endog.map((column) => [...column]);
      },
    };
    assert.equal(isExactlyIdentified(changing), true);
    assert.equal(reads.endog, 1);
  });

  it("gives ivInputs the same answer for columns a record inherits", () => {
    const design = { exog: [], endog: [[1, 2]], instruments: [[1, 2]] };
    const inherited = Object.assign(Object.create(design), { ys: [1, 2] });
    assert.deepEqual(ivInputs(inherited, 2), ivInputs({ ...design, ys: [1, 2] }, 2));
    assert.notEqual(ivInputs(inherited, 2), null);
  });
});

describe("isExactlyIdentified's work budget", () => {
  it("is null past the moments' budget", () => {
    const wide = Array.from({ length: PAST_BUDGET_ROWS }, (_, i) => (i % 2 === 0 ? 1e300 : 1e-300));
    assert.equal(isExactlyIdentified({ exog: [wide], endog: [wide], instruments: [wide] }), null);
  });

  it("is null where ZᵀZ's elimination is past the budget, before or after the moments are formed", () => {
    const scaledIdentity = unitColumns(IDENTITY_SIZE, BUDGET_ROWS, ELIMINATION_PAST_POWER);
    const preflighted = { exog: [], endog: unitColumns(1, BUDGET_ROWS, 0), instruments: scaledIdentity };
    assert.equal(isIdentificationAffordable(preflighted), false);
    assert.equal(isExactlyIdentified(preflighted), null);
    // Z's widest entry squared is within the preflight; the sums over many rows carry ZᵀZ's entries past the budget.
    const summed = Array.from({ length: IDENTITY_SIZE }, () => Array.from({ length: SUMMED_ROWS }, (_, i) => (i === 0 ? 1 : 2 ** SUMMED_POWER)));
    const summedDesign = { exog: [], endog: [Array(SUMMED_ROWS).fill(1)], instruments: summed };
    assert.equal(isIdentificationAffordable(summedDesign), true);
    assert.equal(isExactlyIdentified(summedDesign), null);
  });

  it("is unaffordable before any moment where ZᵀX is too wide to eliminate, whatever its entries", () => {
    const wideCross = { exog: [], endog: Array.from({ length: WIDE_CROSS_COLUMNS }, () => [1]), instruments: [[1]] };
    assert.equal(isIdentificationAffordable(wideCross), false);
    assert.equal(isIdentificationAffordable({ ...wideCross, endog: wideCross.endog.slice(0, 1) }), true);
  });

  it("is null where ZᵀX's elimination is past the budget, and the fit goes ahead from the doubles", () => {
    const data = {
      ys: Array.from({ length: BUDGET_ROWS }, (_, i) => i + 1),
      exog: [],
      endog: unitColumns(IDENTITY_SIZE, BUDGET_ROWS, CROSS_PAST_POWER),
      instruments: unitColumns(IDENTITY_SIZE, BUDGET_ROWS, 0),
      withConstant: false,
      yName: "y",
      names: Array.from({ length: IDENTITY_SIZE }, (_, j) => `x${j}`),
    };
    assert.equal(isExactlyIdentified(data), null);
    assert.ok(Array.isArray(ivSummary(data, { kind: "unadjusted" })));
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

const DEFICIENCIES = [0, 1, 2];

/** The design with one column replaced so it is not identified: an endogenous column of 0s, the last endogenous column a
 *  copy of the first regressor, or the last instrument a copy of the first, whichever the shape allows. */
function madeDeficient(design: IvDesign, kind: number): IvDesign {
  const regressors = [...design.exog, ...design.endog];
  const instruments = [...design.exog, ...design.instruments];
  const [first = [], last = []] = [regressors[0], design.endog.at(-1)];
  if (kind === 1 && regressors.length > 1) return { ...design, endog: [...design.endog.slice(0, -1), [...first]] };
  if (kind === 2 && instruments.length > 1) return { ...design, instruments: [...design.instruments.slice(0, -1), [...(instruments[0] ?? [])]] };
  return { ...design, endog: [...design.endog.slice(0, -1), last.map(() => 0)] };
}

describe("isExactlyIdentified against determinants over generated integer designs", () => {
  it(`agrees on every case, each shape reaching both answers (seed ${PROPERTY_SEED})`, () => {
    const state = { seed: PROPERTY_SEED };
    const next = (choices: readonly number[]): number => {
      state.seed = (Math.imul(state.seed, LCG.multiplier) + LCG.increment) >>> 0;
      return choices[Math.floor((state.seed / LCG.range) * choices.length)] ?? 0;
    };
    const entries = [BIG, -BIG, 2 ** 53, 1, -1, 0, 2];
    const seen = new Map<string, Set<boolean>>();
    Array.from({ length: PROPERTY_CASES }).forEach((_, index) => {
      const [exogCount, endogCount, extra] = [index % 2, 1 + (Math.floor(index / 2) % 2), Math.floor(index / 4) % 2];
      const rows = next([4, 5, 6]);
      const column = (): number[] => Array.from({ length: rows }, () => next(entries));
      const generated: IvDesign = {
        exog: Array.from({ length: exogCount }, column),
        endog: Array.from({ length: endogCount }, column),
        instruments: Array.from({ length: endogCount + extra }, column),
      };
      const design = Math.floor(index / SHAPES) % 2 === 0 ? generated : madeDeficient(generated, next(DEFICIENCIES));
      const expected = identifiedByDeterminants(design);
      assert.equal(isExactlyIdentified(design), expected, `case ${index}: ${JSON.stringify(design)}`);
      const shape = `${exogCount}/${endogCount}/${extra}`;
      seen.set(shape, (seen.get(shape) ?? new Set<boolean>()).add(expected));
    });
    assert.deepEqual(
      [...seen.values()].map((answers) => answers.size),
      Array(SHAPES).fill(2),
    );
  });
});
