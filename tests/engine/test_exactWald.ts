// The robust Wald F from the exact scores (#600): a tested block whose scores are singular is #NUM! whatever the
// column order or units, and a full-rank block's F is bᵀV⁻¹b over the exact score rows and the fit's exact
// coefficients, rounded once. Past its work budget the doubles' covariance decides, as before.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { exactWaldF, type ExactWald } from "../../src/engine/functions/exact-wald-math.ts";
import { robustCovariance, waldF } from "../../src/engine/functions/robust-covariance-math.ts";
import { withWaldCovariance } from "../../src/engine/functions/wald-covariance-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { spilledBeside } from "./formulaAnswers.ts";

// y = 1 + [1, −2, 1, 1, 0, 2, −1, 0, −2] on a constant and x = s + (row mod 3), three groups of three: the group
// scores have rank 1, so the clustered block is singular at every shift s.
const POOLED_DEVIATIONS = [1, -2, 1, 1, 0, 2, -1, 0, -2];
const POOLED_SHIFTS = [6, 7, 10, 18, 32];
const POOLED_GROUP_SIZE = 3;
// Repeated rows whose nonzero residuals sit on identical design rows with opposite signs: every score is parallel.
const PARALLEL_ROWS = [
  [2, 1, 0],
  [1, 0, 1],
  [4, 1, 3],
  [0, 1, 0],
  [1, 0, 1],
  [4, 1, 3],
];
const PARALLEL_REPEATS = 29;
// Three columns whose HC0 scores span two directions.
const RANK_TWO_DESIGN = [
  [1, 0, 0, 1],
  [0, 1, 0, 1],
  [0, 0, 1, 1],
];
const RANK_TWO_RESIDUALS = [1, 1, 0, 0];
// A full-rank block whose fitted doubles are not its exact coefficients: read as dyadics they would give F near 4097.
const NEAR_SINGULAR_TINY = 2 ** -60;
const NEAR_SINGULAR_LEVEL = 5;
// The F's agreement across orders and units: a few roundings of the scores and coefficients.
const UNIT_TOLERANCE = 1e-12;
// y = [1, −1/2, −s] on x = [1, 2, 1], no constant: the slope is −s/6 and HC0's F is s²/(2 − s + 7s²/6), just above half
// the smallest subnormal, so one rounding gives it and a rounding to 53 bits first gives 0.
const SUBNORMAL_RESIDUAL = 2 ** -537;
const SUBNORMAL_X = [1, 2, 1];
const SUBNORMAL_SLOPE_DIVISOR = 6;
// Given residuals whose two score coordinates sit at different powers, and fractional coefficients.
const GIVEN_DESIGN = [
  [0.5, 0.5, 0, 0],
  [1, 1, 1, 1],
];
// The meat is [[2 + 2⁻¹¹⁹, −1], [−1, 1/2]], of determinant 2⁻¹²⁰: b = (−1/2, 1/4) gives F = 1/16; (1/4, −1/2) gives
// 9·2¹¹⁴ + 1/4, which rounds to 9·2¹¹⁴.
const GIVEN_COEFFICIENTS = [-0.5, 0.25];
const GIVEN_F = 1 / 16;
const GIVEN_SWAPPED_COEFFICIENTS = [0.25, -0.5];
const GIVEN_SWAPPED_F = 9 * 2 ** 114;
// Clusters of UNIT_ROWS, two rows each.
const UNIT_GROUPS = [0, 0, 1, 1, 2, 2];
// Units the F does not depend on.
const UNIT_SCALES = [2 ** -30, 1e-3, 10, 2 ** 40];
const UNIT_ROWS = [
  [1.5, 1, 0.2],
  [2.25, 2, -1.1],
  [0.5, 3, 0.7],
  [4, 4, 2.9],
  [3.5, 5, -0.4],
  [6.25, 6, 1.3],
];

const spilledStatistic = (formula: string, rows: readonly (readonly (number | string)[])[], label: string): unknown =>
  spilledBeside(
    formula,
    rows.map((row) => [...row]),
  ).find((row) => row[0] === label)?.[1];

const statistic = (formula: string, rows: readonly (readonly (number | string)[])[]): unknown => spilledStatistic(formula, rows, "F-statistic");

const nearSingularRows = (): number[][] => [
  [NEAR_SINGULAR_TINY, 1, NEAR_SINGULAR_LEVEL],
  [-NEAR_SINGULAR_TINY, 1, NEAR_SINGULAR_LEVEL],
  [2, 0, NEAR_SINGULAR_LEVEL],
  [0, 0, NEAR_SINGULAR_LEVEL],
];

const wald = (rows: bigint[][], weights: number[] | null = null, coefficients: ExactWald["coefficients"] = null): ExactWald => ({
  numerators: { rows, powers: rows[0]?.map(() => 0) ?? [], denominator: 1n },
  weights,
  factor: 1,
  coefficients,
  span: null,
  sums: null,
});

describe("the robust Wald F from the exact scores (#600)", () => {
  it("answers bᵀV⁻¹b over the tested count from the score rows, their weights and the exact coefficients", () => {
    const identity = [
      [1n, 0n],
      [0n, 1n],
    ];
    assert.equal(exactWaldF(wald(identity), [2, 3], 0), 13 / 2);
    assert.equal(exactWaldF(wald(identity, [4, 1]), [2, 3], 0), 10 / 2);
    assert.equal(exactWaldF(wald(identity, null, { integers: [4n, 6n], powers: [0, 0], denominator: 2n }), [0, 0], 0), 13 / 2);
    assert.equal(exactWaldF(wald(identity), [2, 3], 1), 9);
  });

  it("answers #NUM! for a tested block whose score rows are parallel, and null past the work budget", () => {
    const parallel = [
      [1n, 2n],
      [2n, 4n],
    ];
    assert.ok(isSpreadsheetErrorValue(exactWaldF(wald(parallel), [1, 1], 0)));
    const wide = Array.from({ length: 4 }, () => Array.from({ length: 8 }, () => 1n << 100_000n));
    assert.equal(
      exactWaldF(
        wald(wide),
        Array.from({ length: 8 }, () => 1),
        0,
      ),
      null,
    );
  });

  it("answers the doubles' F past the work budget, from the covariance the Wald test reads", () => {
    const wide = Array.from({ length: 4 }, () => Array.from({ length: 2 }, () => 1n << 1_000_000n));
    const displayed = [
      [1, 0],
      [0, 1],
    ];
    const doubles = [
      [2, 0],
      [0, 8],
    ];
    assert.equal(waldF([2, 4], withWaldCovariance(displayed, doubles, wald(wide)), 0), (2 + 2) / 2);
  });

  it("rounds an F below the normal range once, to the nearest subnormal", () => {
    const slope = -SUBNORMAL_RESIDUAL / SUBNORMAL_SLOPE_DIVISOR;
    const ys = [1, -1 / 2, -SUBNORMAL_RESIDUAL];
    const residuals = ys.map((y, row) => y - slope * (SUBNORMAL_X[row] ?? 0));
    const covariance = robustCovariance([SUBNORMAL_X], residuals, false, "hc0", { kind: "refit", ys });
    assert.ok(Array.isArray(covariance));
    assert.equal(waldF([slope], covariance, 0), Number.MIN_VALUE);
  });
});

describe("the doubles' F past the exact Wald budget (#643)", () => {
  it("is #NUM! when the doubles' covariance makes it negative", () => {
    const wide = Array.from({ length: 4 }, () => Array.from({ length: 2 }, () => 1n << 1_000_000n));
    const displayed = [
      [1, 0],
      [0, 1],
    ];
    const indefinite = [
      [2, 0],
      [0, -8],
    ];
    assert.ok(isSpreadsheetErrorValue(waldF([2, 8], withWaldCovariance(displayed, indefinite, wald(wide)), 0)));
    assert.equal(waldF([2, 8], indefinite, 0), -3);
  });
});

describe("a robust Wald F whose scores make the tested block singular (#600)", () => {
  it("answers #NUM! for PANELOLS's clustered F whose group scores have rank 1, at every shift", () => {
    POOLED_SHIFTS.forEach((shift) => {
      const rows = POOLED_DEVIATIONS.map((deviation, row) => [1 + deviation, 1, shift + (row % POOLED_GROUP_SIZE), Math.floor(row / POOLED_GROUP_SIZE), row]);
      const f = statistic('=PANELOLS(A1:A9,B1:C9,D1:D9,E1:E9,FALSE,FALSE,FALSE,"clustered",D1:D9)', rows);
      assert.equal(f, "#NUM!", `${shift}`);
    });
  });

  it("answers #NUM! for singleton clusters, HC0 and HAC:0 on parallel scores", () => {
    const rows = Array.from({ length: PARALLEL_REPEATS }, () => PARALLEL_ROWS)
      .flat()
      .map((row, at) => [...row, at]);
    const end = rows.length;
    [`"cluster",D1:D${end}`, '"hc0"', '"HAC:0"'].forEach((rule) =>
      assert.equal(statistic(`=OLS(A1:A${end},B1:C${end},FALSE,FALSE,${rule})`, rows), "#NUM!", rule),
    );
  });

  it("answers #NUM! for an HC0 block of rank two in either column order", () => {
    [RANK_TWO_DESIGN, [...RANK_TWO_DESIGN].reverse()].forEach((design, order) => {
      const covariance = robustCovariance(design, RANK_TWO_RESIDUALS, false, "hc0");
      assert.ok(Array.isArray(covariance), `${order}`);
      assert.ok(isSpreadsheetErrorValue(waldF([1, 1, 1], covariance, 0)), `${order}`);
    });
  });
});

describe("a full-rank robust Wald F, exactly (#600)", () => {
  it("answers a near-singular full-rank block's F from the exact coefficients, not the fitted doubles", () => {
    const rows = nearSingularRows();
    assert.equal(statistic('=OLS(A1:A4,B1:C4,FALSE,FALSE,"hc0")', rows), 1);
    assert.equal(statistic('=OLS(A1:A4,B1:C4,FALSE,FALSE,"hc1")', rows), 1 / 2);
    assert.equal(statistic('=OLS(A1:A4,B1:C4,FALSE,FALSE,"hc2")', rows), 1 / 2);
    assert.equal(statistic('=OLS(A1:A4,B1:C4,FALSE,FALSE,"hc3")', rows), 1 / 4);
  });

  it("answers a near-singular block's statistic from each refit's exact coefficients: WLS, IV2SLS and PANELOLS", () => {
    const rows = nearSingularRows();
    assert.equal(
      statistic(
        '=WLS(A1:A4,B1:C4,D1:D4,FALSE,FALSE,TRUE,"hc0")',
        rows.map((row) => [...row, 1]),
      ),
      1,
    );
    assert.equal(spilledStatistic('=IV2SLS(A1:A4,B1:B4,C1:C4,C1:C4,FALSE,FALSE,"robust")', rows, "Wald chi2"), 2);
    const paired = rows.flatMap((row, entity) => [
      [...row, entity, 0],
      [...row.map((value) => -value), entity, 1],
    ]);
    assert.equal(statistic('=PANELOLS(A1:A8,B1:C8,D1:D8,E1:E8,TRUE,FALSE,FALSE,"robust")', paired), 1 / 2);
    const mirrored = rows.flatMap((row, entity) => [
      [...row.map((value) => -value), entity + rows.length, 0],
      [...row, entity + rows.length, 1],
    ]);
    assert.equal(statistic('=PANELOLS(A1:A16,B1:C16,D1:D16,E1:E16,TRUE,TRUE,FALSE,"robust")', [...paired, ...mirrored]), 5 / 4);
  });

  it("answers a full-rank F from given residuals whose score coordinates sit at different powers", () => {
    const covariance = robustCovariance(GIVEN_DESIGN, [NEAR_SINGULAR_TINY, -NEAR_SINGULAR_TINY, 1, -1], false, "hc0");
    assert.ok(Array.isArray(covariance));
    assert.equal(waldF(GIVEN_COEFFICIENTS, covariance, 0), GIVEN_F);
    assert.equal(waldF(GIVEN_SWAPPED_COEFFICIENTS, covariance, 0), GIVEN_SWAPPED_F);
  });

  it("answers the same F in reversed column order and in other units, for every robust rule", () => {
    const end = UNIT_ROWS.length;
    const grouped = (rows: number[][]): number[][] => rows.map((row, at) => [...row, UNIT_GROUPS[at] ?? 0]);
    const reversed = UNIT_ROWS.map(([y = 0, a = 0, b = 0]) => [y, b, a]);
    ['"hc0"', '"hc1"', '"hc2"', '"hc3"', '"HAC:1",TRUE', `"cluster",D1:D${end}`].forEach((rule) => {
      const formula = `=OLS(A1:A${end},B1:C${end},TRUE,FALSE,${rule})`;
      const base = statistic(formula, grouped(UNIT_ROWS));
      assert.equal(typeof base, "number", rule);
      const near = (value: unknown, label: string): void =>
        assert.ok(
          typeof value === "number" && typeof base === "number" && Math.abs(value - base) <= UNIT_TOLERANCE * base,
          `${rule} ${label} ${value} ${base}`,
        );
      near(statistic(formula, grouped(reversed)), "reversed");
      UNIT_SCALES.forEach((scale) =>
        near(statistic(formula, grouped(UNIT_ROWS.map(([y = 0, a = 0, b = 0]) => [y * scale, a / scale, b * scale]))), `${scale}`),
      );
    });
  });
});
