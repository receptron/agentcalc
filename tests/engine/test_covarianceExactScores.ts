// A sandwich covariance's scores are exact before they are rounded (#525): a small genuine one survives, a structural
// zero stays 0, and neither a reciprocal, a group sum nor a weighted square leaves the number range on the way. The
// Wald test reads its block as correlations, largest pivot first, and parallel scores give it a block singular to
// rounding.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { robustCovariance, waldF, type RobustType } from "../../src/engine/functions/robust-covariance-math.ts";
import { scoreCovariance, type ScoreRule } from "../../src/engine/functions/cluster-hac-covariance-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { spilledBeside } from "./formulaAnswers.ts";

const HC_TYPES: readonly RobustType[] = ["hc0", "hc1", "hc2", "hc3"];
// A shift so small that the constant is (1 + d) times the first cell's mean less d times the second's.
const SHIFT = 2 ** -49;
const RELATIVE_ROUNDING = 1e-14;
// A covariance scale whose square overflows, and one whose square underflows.
const SCALES = [1e200, 1e-200];
// A column so small that 1 / Σx² overflows, though each score is ±½.
const TINY_COLUMN = 1e-155;
// Products of these pass the largest double when two are summed, before the division by D.
const LARGE_COLUMN = 6e153;
const LARGE_RESIDUAL = 2e154;
// Each run of HAC:3 contributes 2^-1076; four of them make the smallest double exactly.
const SUBNORMAL_RESIDUAL = 2 ** -535;

// Rows (y, x1, x2) whose scores, after the fit, all lie on one line; repeated, their Gram matrix must stay rank one.
const PARALLEL_ROWS = [
  [2, 1, 0],
  [1, 0, 1],
  [4, 1, 3],
  [0, 1, 0],
  [1, 0, 1],
  [4, 1, 3],
];
const PARALLEL_REPEATS = 29;
// Moves every score past the range the Gram matrix is summed in plain doubles.
const FAR_SCALE = 2 ** 300;
// Past the count of arguments a spread can pass.
const LONG_COUNT = 150_000;
// Each sign's group sums to ±n/2, so 2(n/2)² / n².
const TWO_CLUSTER_VARIANCE = 0.5;

const ones = (count: number): number[] => Array.from({ length: count }, () => 1);

const firstVariance = (covariance: unknown): number => {
  assert.ok(Array.isArray(covariance) && Array.isArray(covariance[0]), `${JSON.stringify(covariance)}`);
  const value: unknown = covariance[0][0];
  assert.equal(typeof value, "number");
  return Number(value);
};

const near = (found: number, expected: number, label: string): void =>
  assert.ok(Math.abs(found - expected) <= RELATIVE_ROUNDING * Math.abs(expected), `${label}: ${found} vs ${expected}`);

describe("a sandwich covariance's exact scores (#525)", () => {
  it("keeps HC's small variance of a constant on a shifted binary predictor", () => {
    const columns = [ones(4), [SHIFT, SHIFT, 1 + SHIFT, 1 + SHIFT]];
    assert.equal(firstVariance(robustCovariance(columns, [0, 0, 1, -1], true, "hc0")), (SHIFT * SHIFT) / 2);
    HC_TYPES.forEach((type) => assert.ok(firstVariance(robustCovariance(columns, [0, 0, 1, -1], true, type)) > 0, type));
  });

  it("gives a constant that is an exact cell mean a variance of 0 under cluster and HAC", () => {
    const rules: ScoreRule[] = [
      { kind: "cluster", groups: [0, 0, 0, 1, 0], count: 2 },
      { kind: "hac", maxLags: 0, corrected: false },
      { kind: "hac", maxLags: 1, corrected: false },
    ];
    rules.forEach((rule) => assert.equal(firstVariance(scoreCovariance([ones(5), [0, 0, 0, 1, 1]], [0, 0, 0, 1, -1], true, rule)), 0, rule.kind));
  });

  it("forms a variance whose reciprocal of Σx² overflows, and one whose sums pass the largest double", () => {
    const tiny: ScoreRule[] = [
      { kind: "hac", maxLags: 0, corrected: false },
      { kind: "cluster", groups: [0, 1], count: 2, corrected: false },
    ];
    tiny.forEach((rule) =>
      assert.equal(firstVariance(scoreCovariance([[TINY_COLUMN, TINY_COLUMN]], [TINY_COLUMN, -TINY_COLUMN], false, rule)), 1 / 2, rule.kind),
    );
    const ratio = LARGE_RESIDUAL / LARGE_COLUMN;
    const large: ScoreRule[] = [
      { kind: "hac", maxLags: 1, corrected: false },
      { kind: "cluster", groups: [0, 0, 1, 1], count: 2, corrected: false },
    ];
    large.forEach((rule) => {
      const found = firstVariance(
        scoreCovariance(
          [ones(4).map(() => LARGE_COLUMN)],
          [1, 1, -1, -1].map((sign) => sign * LARGE_RESIDUAL),
          false,
          rule,
        ),
      );
      near(
        found,
        firstVariance(
          scoreCovariance(
            [ones(4)],
            [1, 1, -1, -1].map((sign) => sign * ratio),
            false,
            rule,
          ),
        ),
        rule.kind,
      );
    });
  });

  it("keeps a variance that is the smallest double exactly", () => {
    const residuals = [1, -1, 1, -1].map((sign) => sign * SUBNORMAL_RESIDUAL);
    assert.equal(firstVariance(scoreCovariance([ones(4)], residuals, false, { kind: "hac", maxLags: 3, corrected: false })), Number.MIN_VALUE);
  });
});

describe("the Wald test's rounding check (#525)", () => {
  it("answers a full-rank block at any scale, and #NUM! for a singular one", () => {
    SCALES.forEach((scale) => {
      const full = [
        [2 * scale, scale],
        [scale, 2 * scale],
      ];
      near(Number(waldF([Math.sqrt(scale), Math.sqrt(scale)], full, 0)), 1 / 3, `${scale}`);
      const singular = full.map((row) => row.map(() => scale));
      assert.ok(isSpreadsheetErrorValue(waldF([1, 2], singular, 0)), `${scale}`);
    });
  });

  it("answers #NUM! for a rank-two HC0 block of three, in every order", () => {
    const rows = [
      [1, 0, 0],
      [0, 0, 1],
      [-1, 1, -0.0005],
    ];
    const design = [0, 1, 2].map((j) => [...rows, ...rows].map((row) => row[j] ?? 0));
    const covariance = robustCovariance(design, [1, 1, 0, -1, -1, 0], false, "hc0");
    assert.ok(Array.isArray(covariance));
    const orders = [
      [0, 1, 2],
      [0, 2, 1],
      [1, 0, 2],
      [1, 2, 0],
      [2, 0, 1],
      [2, 1, 0],
    ];
    orders.forEach((order) => {
      const block = order.map((i) => order.map((j) => covariance[i]?.[j] ?? 0));
      assert.ok(isSpreadsheetErrorValue(waldF([1, 2, 3], block, 0)), order.join(""));
    });
  });

  it("answers #NUM! for a Wald test whose scores are parallel, however many rows repeat them", () => {
    const rows = Array.from({ length: PARALLEL_REPEATS }, () => PARALLEL_ROWS).flat();
    const end = rows.length;
    const fStatistic = (cells: (string | number)[][], formula: string): unknown => spilledBeside(formula, cells).find((row) => row[0] === "F-statistic")?.[1];
    ['"hc0"', '"HAC:0"'].forEach((rule) => assert.equal(fStatistic(rows, `=OLS(A1:A${end},B1:C${end},FALSE,FALSE,${rule})`), "#NUM!", rule));
    const singletons = rows.map((row, at) => [...row, at + 1]);
    assert.equal(fStatistic(singletons, `=OLS(A1:A${end},B1:C${end},FALSE,FALSE,"cluster",D1:D${end})`), "#NUM!", "singleton clusters");
    const far = rows.map((row) => row.map((value) => value * FAR_SCALE));
    assert.equal(fStatistic(far, `=OLS(A1:A${end},B1:C${end},FALSE,FALSE,"hc0")`), "#NUM!", "past the plain range");
  });

  it("reads a long design whose values do not fit one argument list", () => {
    const residuals = Array.from({ length: LONG_COUNT }, (_, at) => (at % 2 === 0 ? 1 : -1));
    near(firstVariance(robustCovariance([ones(LONG_COUNT)], residuals, false, "hc0")), 1 / LONG_COUNT, "HC0");
    const groups = residuals.map((residual) => (residual > 0 ? 0 : 1));
    const rule: ScoreRule = { kind: "cluster", groups, count: 2, corrected: false };
    near(firstVariance(scoreCovariance([ones(LONG_COUNT)], residuals, false, rule)), TWO_CLUSTER_VARIANCE, "two clusters");
  });
});
