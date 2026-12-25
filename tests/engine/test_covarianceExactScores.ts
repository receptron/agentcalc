// Where the caller's source allows exact scores and the design is within their
// work budget, a sandwich covariance's scores are exact before they are rounded (#525), from the
// response's exact residuals: a small genuine one survives, a structural zero stays 0 however the fitted residuals
// round, and neither a reciprocal, a group sum nor a weighted square leaves the number range on the way where the
// variance itself is a double. The Wald test reads the exact scores too (test_exactWald.ts).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { robustCovariance, waldF, type RobustType } from "../../src/engine/functions/robust-covariance-math.ts";
import { scoreCovariance, type ScoreRule } from "../../src/engine/functions/cluster-hac-covariance-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { waldCovarianceOf, type WaldCovariance } from "../../src/engine/functions/wald-covariance-math.ts";
import { GIVEN_RESIDUALS } from "../../src/engine/functions/exact-scores-math.ts";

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
// Scores ±s/2 give a variance of 2^-1075 before PANELOLS's correction 4/2, which lifts it to the smallest double; DID's
// clustered correction lifts its treated variance there the same way.
const FLOOR_RESIDUAL = 2 ** -537;

const exactFactorOf = (covariance: WaldCovariance): number | undefined => covariance.exactWald?.factor;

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

// Outcomes whose cell means need more digits than a double: the fitted residuals round, the exact ones cancel.
const THIRDS_ROWS = [0, 1, 3, 0, 1, 3].map((y, row) => [y, row < 3 ? 0 : 1, row < 3 ? 1 : 2]);
const SEVENS_ROWS = [7, 7, 5, 7, 0].map((y, row) => [y, row < 2 ? 0 : 1]);
const SEVENS_TYPES = ["hc0", "hc1", "hc2", "hc3", "hac:0", "hac:1"];
// Each cell of a two-by-two design is its own cluster, so every group's exact scores are 0.
const CELL_OUTCOMES = [
  [0, 1, 3],
  [5, 6, 8],
  [2, 2, 9],
  [1, 4, 4],
];
const CELL_ROWS = [
  [0, 0],
  [1, 0],
  [0, 1],
  [1, 1],
].flatMap(([treated, post], cell) =>
  (CELL_OUTCOMES[cell] ?? []).map((y) => [y, treated ?? 0, post ?? 0, cell + 1, ...[0, 1, 2, 3].map((other) => Number(other === cell))]),
);

const ones = (count: number): number[] => Array.from({ length: count }, () => 1);

/** Each coefficient row's standard error and statistic. */
const errorsAndStatistics = (table: readonly (readonly unknown[])[], count: number): unknown[][] => table.slice(1, 1 + count).map((row) => [row[2], row[3]]);

const firstVariance = (covariance: unknown): number => {
  assert.ok(Array.isArray(covariance) && Array.isArray(covariance[0]), `${JSON.stringify(covariance)}`);
  const value: unknown = covariance[0][0];
  assert.equal(typeof value, "number");
  return Number(value);
};

const near = (found: number, expected: number, label: string): void =>
  assert.ok(Math.abs(found - expected) <= RELATIVE_ROUNDING * Math.abs(expected), `${label}: ${found} vs ${expected}`);

// Blocks of rank two whose rounded Gram matrices are near singular: cell means put β at (0, 1) and HC0 at
// diag(t²/2, ½), so F is exactly 1 (½ under HC1's n/df of 2).
const NEAR_SINGULAR_CASES = [
  { tiny: 2 ** -27, top: 5, bottom: 5 },
  { tiny: 2 ** -24, top: 3, bottom: 7 },
];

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
});

describe("a fitted response's exact residuals (#525)", () => {
  it("gives a fitted constant that is an exact cell mean an error of 0 however the fitted residuals round", () => {
    const [, clustered] = spilledBeside('=OLS(A1:A6,B1:B6,TRUE,FALSE,"cluster",C1:C6)', THIRDS_ROWS);
    assert.deepEqual([clustered?.[2], clustered?.[3]], [0, "#NUM!"]);
    SEVENS_TYPES.forEach((type) => {
      const [, constant] = spilledBeside(`=OLS(A1:A5,B1:B5,TRUE,FALSE,"${type}")`, SEVENS_ROWS);
      assert.deepEqual([constant?.[2], constant?.[3]], [0, "#NUM!"], type);
    });
  });

  it("gives DID's clustered error 0 where both clusters have the same cell means, though centring y rounds", () => {
    const tiny = 2 ** -53;
    const ys = [tiny, 9, 1, 2, tiny, 1, 1, 2, tiny, 5, 1, 2, tiny, 5, 1, 2];
    const rows = ys.map((y, row) => [y, row % 2, Math.floor(row / 2) % 2, row < ys.length / 2 ? 1 : 2]);
    const [, , , treatedPost] = spilledBeside("=DID(A1:A16,B1:B16,C1:C16,,D1:D16)", rows);
    assert.deepEqual([treatedPost?.[2], treatedPost?.[3], treatedPost?.[4]], [0, "#NUM!", "#NUM!"]);
  });

  it("gives DID's and PANELOLS's clustered errors 0 where each cluster's exact scores are 0", () => {
    const zeros = Array.from({ length: CELL_OUTCOMES.length }, () => [0, "#NUM!"]);
    assert.deepEqual(errorsAndStatistics(spilledBeside("=DID(A1:A12,B1:B12,C1:C12,,D1:D12)", CELL_ROWS), zeros.length), zeros);
    const panel = spilledBeside('=PANELOLS(A1:A12,E1:H12,D1:D12,,FALSE,FALSE,FALSE,"clustered",D1:D12)', CELL_ROWS);
    assert.deepEqual(errorsAndStatistics(panel, zeros.length), zeros);
  });
});

describe("a sandwich covariance's scores at the number range's ends (#525)", () => {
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

describe("the Wald test's singular blocks (#525)", () => {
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
});

describe("the Wald test's full-rank and parallel blocks (#525)", () => {
  it("answers a near-singular full-rank block's F exactly, however the Gram matrix of the rounded scores rounds", () => {
    NEAR_SINGULAR_CASES.forEach(({ tiny, top, bottom }) => {
      const rows = [
        [tiny, 1, top],
        [-tiny, 1, top],
        [2, 0, bottom],
        [0, 0, bottom],
      ];
      const fOf = (rule: string, cells: (number | string)[][]): unknown =>
        spilledBeside(`=OLS(A1:A4,B1:C4,FALSE,FALSE,${rule})`, cells).find((row) => row[0] === "F-statistic")?.[1];
      assert.equal(fOf('"hc0"', rows), 1, `${tiny}`);
      assert.equal(fOf('"hc1"', rows), 1 / 2, `${tiny}`);
    });
  });

  it("answers a full-rank block whose rounded determinant is tiny exactly", () => {
    const tiny = 2 ** -25;
    const rows = [
      [tiny, 1, 1],
      [-tiny, 1, 1],
      [2, 0, 1],
      [0, 0, 1],
    ];
    const f = spilledBeside('=OLS(A1:A4,B1:C4,FALSE,FALSE,"hc0")', rows).find((row) => row[0] === "F-statistic")?.[1];
    assert.equal(f, 1);
  });

  it("answers #NUM! for a Wald test whose scores are parallel", () => {
    const rows = Array.from({ length: PARALLEL_REPEATS }, () => PARALLEL_ROWS).flat();
    const end = rows.length;
    const fStatistic = (cells: (string | number)[][], formula: string): unknown => spilledBeside(formula, cells).find((row) => row[0] === "F-statistic")?.[1];
    ['"hc0"', '"HAC:0"'].forEach((rule) => assert.equal(fStatistic(rows, `=OLS(A1:A${end},B1:C${end},FALSE,FALSE,${rule})`), "#NUM!", rule));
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

describe("a finite-sample factor taken into the exact variance before it rounds (#666)", () => {
  it("scales the covariance the Wald test reads, and the exact scores' factor, with the covariance itself", () => {
    const rule: ScoreRule = { kind: "hac", maxLags: 0, corrected: false };
    const [design, residuals] = [[[1, 2, 3, 4]], [1, -1, 2, -2]];
    const [plain, scaledBlock] = [scoreCovariance(design, residuals, false, rule), scoreCovariance(design, residuals, false, rule, GIVEN_RESIDUALS, 2)];
    assert.ok(Array.isArray(plain) && Array.isArray(scaledBlock));
    const doubled = (matrix: number[][]): number[][] => matrix.map((row) => row.map((value) => 2 * value));
    assert.deepEqual([scaledBlock.map((row) => [...row]), waldCovarianceOf(scaledBlock)], [doubled(plain), doubled(waldCovarianceOf(plain))]);
    assert.equal(exactFactorOf(scaledBlock), 2 * (exactFactorOf(plain) ?? 0));
  });

  it("takes PANELOLS's and DID's correction into the exact variance before it rounds, at the subnormal floor (#666)", () => {
    const rows = [
      [FLOOR_RESIDUAL, 1, 0, 1],
      [-FLOOR_RESIDUAL, 1, 0, 2],
      [1, 1, 1, 3],
      [-1, 1, 1, 4],
    ];
    const [, first] = spilledBeside('=PANELOLS(A1:A4,B1:C4,D1:D4,,FALSE,FALSE,FALSE,"robust")', rows);
    assert.equal(first?.[2], FLOOR_RESIDUAL);
    const s = FLOOR_RESIDUAL;
    const didRows = [
      [0, 0, 0, 2],
      [-s, 0, 1, 1],
      [0, 1, 0, 2],
      [-1, 1, 1, 2],
      [-1, 0, 0, 2],
      [1, 0, 1, 0],
      [2 * s, 1, 0, 1],
      [2 * s, 1, 1, 2],
    ];
    const [, , treated] = spilledBeside("=DID(A1:A8,B1:B8,C1:C8,,D1:D8)", didRows);
    assert.equal(treated?.[2], Math.sqrt(Number.MIN_VALUE));
  });
});
