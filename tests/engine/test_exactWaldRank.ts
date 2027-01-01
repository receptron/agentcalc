// A robust Wald block that is singular past the exact Wald F's work budget (#643): the weighted rows or exact cluster
// sums decide it, so the F is #NUM! rather than the inverse of a rounded singular block. Generated cases print their seed;
// rerun one with WALD_RANK_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import { scoreCovariance, type ScoreRule } from "../../src/engine/functions/cluster-hac-covariance-math.ts";
import type { ScoreSource } from "../../src/engine/functions/exact-scores-math.ts";
import { exactWaldF, type ExactWald } from "../../src/engine/functions/exact-wald-math.ts";
import { eliminateBelow, exactRank, isTestedBlockSingular, observationSpan, type ScoreSpan } from "../../src/engine/functions/exact-wald-rank-math.ts";
import { twoWayInputs } from "../../src/engine/functions/panel-exact-scores-math.ts";
import { robustCovariance, waldF, type RobustType } from "../../src/engine/functions/robust-covariance-math.ts";
import type { WaldCovariance } from "../../src/engine/functions/wald-covariance-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { spilledBeside } from "./formulaAnswers.ts";

const SEED = Number(process.env["WALD_RANK_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 300;
// Regressors past the exact Wald F's budget: 100 rows of cosines, only k − 2 of them with a residual.
const PAST_BUDGET_SIZES = [10, 12, 16];
const PAST_BUDGET_ROWS = 100;
const SPARSE_SHORTFALL = 2;
// Generated designs: a few small whole-number columns, a few more rows than columns.
const MAX_COLUMNS = 5;
const MAX_EXTRA_ROWS = 6;
const ENTRY_RANGE = 7;
const ZERO_RESIDUAL_SHARE = 0.5;
const MAX_GROUPS = 4;
const MAX_LAGS = 3;
const ROBUST_TYPES: readonly RobustType[] = ["hc0", "hc1", "hc2", "hc3"];
// Each repeated design row appears twice with residuals −1 and +1 (Codex's pooled PANELOLS case on #643).
const PANEL_ROWS = 100;
// A WLS fit whose last row has weight 0 but a nonzero residual: its row must not count as a direction.
// HAC whose window sums are wide and many though few observations score: their rank is past its budget.
const [HAC_WIDE_K, HAC_WIDE_LAGS, HAC_SIN_ROWS] = [12, 90, 10];
const ZERO_WEIGHT_COLUMNS = [
  [1, 1, 0, 0],
  [0, 0, 1, 1],
];
const ZERO_WEIGHT_WEIGHTS = [1, 1, 1, 0];
const ZERO_WEIGHT_YS = [1, -1, 0, 1];

const cosineDesign = (k: number, n: number): number[][] =>
  Array.from({ length: k }, (_, j) => Array.from({ length: n }, (_, i) => Math.cos((i + 1) * (j + 1))));

const exactWaldOf = (covariance: WaldCovariance): ExactWald | undefined => covariance.exactWald;

const integer = (random: Random): number => Math.floor(random() * ENTRY_RANGE) - Math.floor(ENTRY_RANGE / 2);

function generatedFit(random: Random): { design: number[][]; residuals: number[] } {
  const k = 1 + Math.floor(random() * MAX_COLUMNS);
  const n = k + 2 + Math.floor(random() * MAX_EXTRA_ROWS);
  const design = Array.from({ length: k }, () => Array.from({ length: n }, () => integer(random)));
  const residuals = Array.from({ length: n }, () => (random() < ZERO_RESIDUAL_SHARE ? 0 : integer(random)));
  return { design, residuals };
}

const wholeRows = (design: readonly number[][]): bigint[][] => (design[0] ?? []).map((_, i) => design.map((column) => BigInt(column[i] ?? 0)));

function generatedRule(random: Random, n: number): ScoreRule {
  if (random() < 1 / 2) return { kind: "hac", maxLags: Math.floor(random() * Math.min(MAX_LAGS, n - 1)), corrected: random() < 1 / 2 };
  const count = 2 + Math.floor(random() * (MAX_GROUPS - 1));
  return { kind: "cluster", groups: Array.from({ length: n }, () => Math.floor(random() * count)), count };
}

/** Every first coordinate's exact-route singularity against the span's. */
function assertSameDecision(covariance: WaldCovariance, size: number, where: string): void {
  const { exactWald } = covariance;
  assert.ok(exactWald?.span, where);
  Array.from({ length: size }, (_, first) => first).forEach((first) => {
    const unasked = { ...exactWald, span: (): ScoreSpan => assert.fail(`${where}: the span is formed only past the budget`) };
    const exact = exactWaldF(
      unasked,
      Array.from({ length: size }, () => 1),
      first,
    );
    assert.notEqual(exact, null, `${where} first ${first}`);
    assert.equal(isTestedBlockSingular(exactWald.span?.() ?? { rows: [], gram: [] }, first, size), isSpreadsheetErrorValue(exact), `${where} first ${first}`);
  });
}

function panelRows(k: number): number[][] {
  const repeated = k - SPARSE_SHORTFALL;
  return Array.from({ length: PANEL_ROWS }, (_, i) => {
    const place = i < 2 * repeated ? Math.floor(i / 2) : i - repeated;
    const x = Array.from({ length: k }, (_, j) => (j === 0 ? 1 : Math.cos(j * (1 + place))));
    return [i < 2 * repeated ? 2 * (i % 2) : 1, ...x, i + 1];
  });
}

const columnName = (index: number): string => String.fromCharCode("A".charCodeAt(0) + index);

describe("exactRank", () => {
  it("skips a column with no pivot and swaps a row up to one with a pivot", () => {
    assert.equal(
      exactRank(
        [
          [0n, 0n, 1n],
          [0n, 2n, 3n],
          [0n, 4n, 6n],
        ],
        3,
      ),
      2,
    );
    assert.equal(
      exactRank(
        [
          [0n, 1n],
          [1n, 0n],
        ],
        2,
      ),
      2,
    );
    assert.equal(exactRank([], 2), 0);
  });
});

describe("eliminateBelow", () => {
  it("reads the pivot once per step, so a row that is the pivot row itself leaves later rows its value", () => {
    const pivotRow = [2n, 3n];
    const rows = [pivotRow, pivotRow, [1n, 4n]];
    eliminateBelow(rows, 0, 0, 1n);
    assert.deepEqual(rows[2], [2n, 8n]);
  });
});

describe("a robust Wald block singular past the exact Wald F's budget (#643)", () => {
  it("answers #NUM! for given residuals on fewer rows than regressors, HC0 to HC3", () => {
    PAST_BUDGET_SIZES.forEach((k) => {
      const residuals = Array.from({ length: PAST_BUDGET_ROWS }, (_, i) => (i < k - SPARSE_SHORTFALL ? Math.sin(i + 1) : 0));
      const coefficients = Array.from({ length: k }, (_, j) => 1 + j);
      ROBUST_TYPES.forEach((type) => {
        const covariance = robustCovariance(cosineDesign(k, PAST_BUDGET_ROWS), residuals, false, type);
        assert.ok(Array.isArray(covariance), `${k} ${type}`);
        assert.ok(isSpreadsheetErrorValue(waldF(coefficients, covariance, 0)), `${k} ${type}`);
      });
    });
  });

  it("answers a full-rank block past the budget from the score sums, and null without them", () => {
    const [k = 0] = PAST_BUDGET_SIZES;
    const residuals = Array.from({ length: PAST_BUDGET_ROWS }, (_, i) => Math.sin(i + 1));
    const covariance = robustCovariance(cosineDesign(k, PAST_BUDGET_ROWS), residuals, false, "hc0");
    assert.ok(Array.isArray(covariance));
    const exactWald = exactWaldOf(covariance);
    assert.ok(exactWald);
    const coefficients = Array.from({ length: k }, (_, j) => 1 + j);
    const exact = exactWaldF(exactWald, coefficients, 0);
    assert.equal(typeof exact, "number");
    assert.equal(waldF(coefficients, covariance, 0), exact);
    assert.equal(exactWaldF({ ...exactWald, sums: null }, coefficients, 0), null);
  });

  it("answers #NUM! for PANELOLS whose repeated rows' residuals cancel, past the budget", () => {
    PAST_BUDGET_SIZES.forEach((k) => {
      const last = columnName(k);
      const entities = columnName(k + 1);
      const formula = `=PANELOLS(A1:A${PANEL_ROWS},B1:${last}${PANEL_ROWS},${entities}1:${entities}${PANEL_ROWS},,FALSE,FALSE,FALSE,"robust")`;
      const f = spilledBeside(formula, panelRows(k)).find((row) => row[0] === "F-statistic")?.[1];
      assert.equal(f, "#NUM!", `${k}`);
    });
  });
});

describe(`the span's singularity is the exact Wald F's (seed ${SEED})`, () => {
  it("agrees with the exact route on generated HC, cluster and HAC fits, for every first tested coordinate", () => {
    forTrials(SEED, TRIALS, (random) => {
      const { design, residuals } = generatedFit(random);
      if (exactRank(wholeRows(design), design.length) < design.length) return;
      const where = `seed ${SEED} ${JSON.stringify({ design, residuals })}`;
      const hc = robustCovariance(design, residuals, false, pick(random, ROBUST_TYPES));
      if (Array.isArray(hc)) assertSameDecision(hc, design.length, `${where} hc`);
      const rule = generatedRule(random, residuals.length);
      const scored = scoreCovariance(design, residuals, false, rule);
      if (Array.isArray(scored)) assertSameDecision(scored, design.length, `${where} ${JSON.stringify(rule)}`);
    });
  });

  it("reads HAC's observation rows rather than its window sums, which leave the rank and the bordered form past their budgets", () => {
    const residuals = Array.from({ length: PAST_BUDGET_ROWS }, (_, i) => (i === 0 ? 2 ** -700 : i < HAC_SIN_ROWS ? Math.sin(i + 1) : 0));
    const rule: ScoreRule = { kind: "hac", maxLags: HAC_WIDE_LAGS, corrected: false };
    const covariance = scoreCovariance(cosineDesign(HAC_WIDE_K, PAST_BUDGET_ROWS), residuals, false, rule);
    assert.ok(Array.isArray(covariance));
    const coefficients = Array.from({ length: HAC_WIDE_K }, (_, i) => i + 1);
    assert.ok(isSpreadsheetErrorValue(waldF(coefficients, covariance, 0)));
    // The window sums are there but past the bordered route's budget, so the span alone answers.
    const exactWald = exactWaldOf(covariance);
    assert.ok(exactWald?.sums);
    assert.equal(exactWaldF({ ...exactWald, span: null }, coefficients, 0), null);
  });

  it("reads a weighted fit's rows with their weights, a row of weight 0 adding no direction", () => {
    const [columns, weights, ys] = [ZERO_WEIGHT_COLUMNS, ZERO_WEIGHT_WEIGHTS, ZERO_WEIGHT_YS];
    const whitened = columns.map((column) => column.map((x, i) => x * Math.sqrt(weights[i] ?? 0)));
    const source: ScoreSource = { kind: "weighted", design: columns, powers: [0, 0], ys, unitsPower: 0, weights };
    const covariance = robustCovariance(whitened, [1, -1, 0, 0], false, "hc0", source);
    assert.ok(Array.isArray(covariance));
    assertSameDecision(covariance, columns.length, "zero weight");
    assert.equal(isTestedBlockSingular(exactWaldOf(covariance)?.span?.() ?? { rows: [], gram: [] }, 0, columns.length), true);
  });
});

describe("which rows and coordinates the span reads, and where it stops", () => {
  it("counts a two-way panel's indicator coordinates as untested: a slope full rank beside them though S is not", () => {
    // Entity and period cells 00 four times, then 01, 10, 11.
    const entities = [0, 0, 0, 0, 0, 1, 1];
    const times = [0, 0, 0, 0, 1, 0, 1];
    const effects = { entities, entityCount: 2, times, timeCount: 2, entityEffects: true, timeEffects: true };
    const inputs = twoWayInputs([[1, -1, 1, -1, 0, 0, 0]], [1, 1, -1, -1, 0, 0, 0], effects, times, entities.length);
    assert.ok(inputs);
    const span = observationSpan(inputs.exact, inputs.factors.integers)();
    assert.ok(exactRank(span.rows, span.gram.length) < span.gram.length);
    assert.equal(isTestedBlockSingular(span, 0, 1), false);
  });

  it("tests from the first tested coordinate past the budget, the earlier ones untested", () => {
    // Scores wide past the exact Wald budget, all along the second coordinate of an identity design whose third
    // coordinate is hidden from the covariance, as a two-way panel's indicators are.
    const wide = Array.from({ length: 4 }, () => [0n, 1n << 1_000_000n]);
    const span = {
      rows: [[0n, 1n, 0n]],
      gram: [
        [1n, 0n, 0n],
        [0n, 1n, 0n],
        [0n, 0n, 1n],
      ],
    };
    const wald = { numerators: { rows: wide, powers: [0, 0], denominator: 1n }, weights: null, factor: 1, coefficients: null, span: () => span, sums: null };
    assert.equal(exactWaldF(wald, [1, 1], 1), null);
    assert.ok(isSpreadsheetErrorValue(exactWaldF(wald, [1, 1], 0)));
  });

  it("answers null past its own work budget, and the exact Wald F leaves the doubles to decide", () => {
    const wide = [[1n << 1_000_000n, 1n]];
    const span = {
      rows: wide,
      gram: [
        [1n, 0n],
        [0n, 1n],
      ],
    };
    assert.equal(isTestedBlockSingular(span, 0, 2), null);
    const wald = { numerators: { rows: wide, powers: [0, 0], denominator: 1n }, weights: null, factor: 1, coefficients: null, span: () => span, sums: null };
    assert.equal(exactWaldF(wald, [1, 1], 0), null);
  });
});
