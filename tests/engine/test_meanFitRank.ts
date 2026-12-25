// A robust Wald F past the exact scores' budget (#643): where y's mean is exactly the fit, the distinct design rows
// whose y is not the mean bound the covariance's rank, and a tested block wider than that is #NUM!; a negative or
// infinite F from the doubles is #NUM! too, for robust covariances only. Generated cases print their seed; rerun one
// with MEAN_FIT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { scoreCovariance, type ScoreRule } from "../../src/engine/functions/cluster-hac-covariance-math.ts";
import { exactRank } from "../../src/engine/functions/exact-wald-rank-math.ts";
import { meanFitRankBound, sourceRankBound } from "../../src/engine/functions/mean-fit-rank-math.ts";
import { robustCovariance, waldF, type RobustType } from "../../src/engine/functions/robust-covariance-math.ts";
import { withRobustDoubles, type WaldCovariance } from "../../src/engine/functions/wald-covariance-math.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";

const SEED = Number(process.env["MEAN_FIT_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 200;
// Generated mean fits: a constant and small whole-number columns; some rows repeated in pairs whose ys straddle 1.
const [MAX_COLUMNS, MAX_PAIRS, MAX_SINGLES, ENTRY_RANGE] = [5, 4, 6, 7];
const ROBUST_TYPES: readonly RobustType[] = ["hc0", "hc1", "hc2", "hc3"];
// Codex's pooled PANELOLS on #643: 100 rows, k − 2 of them repeated with ys 0 and 2, the rest 1.
const PANEL_ROWS = 100;
const PANEL_SIZES = [10, 16, 19, 20, 24, 25];
const SPARSE_SHORTFALL = 2;
// From this size the pooled design is past the exact scores' budget, so no exact route reads it.
const MIN_PAST_SCORES_BUDGET = 19;
const LETTERS = 26;
// Ordinary full-precision fits whose exact scores are past budget keep their F.
const WIDE_FITS = [
  [20, 1000],
  [30, 300],
];
// A positive definite block an ordinary floating-point Cholesky would reject; its F is 2^50.
const NEAR_SINGULAR_STEP = 2 ** -51;
// A coefficient whose square passes the largest double: the doubles' F is Infinity, or NaN where squares cancel.
const HUGE_COEFFICIENT = 1e200;
// Columns of the widest doubles over many rows: the orthogonality check is past its work budget.
const [WIDE_ROWS, WIDEST, NARROWEST] = [160_000, Number.MAX_VALUE, Number.MIN_VALUE];

const range = (count: number): number[] => Array.from({ length: count }, (_, i) => i);
const columnsOf = (rows: readonly (readonly number[])[]): number[][] => range(rows[0]?.length ?? 0).map((j) => rows.map((row) => row[j] ?? 0));

/** A fit whose y has its mean as the exact least-squares fit: paired copies of a row with ys 1 ± d, other rows at 1. */
function meanFit(random: Random): { columns: number[][]; ys: number[]; pairs: number } {
  const k = 1 + Math.floor(random() * MAX_COLUMNS);
  const pairs = 1 + Math.floor(random() * MAX_PAIRS);
  const row = (): number[] => [1, ...range(k - 1).map(() => Math.floor(random() * ENTRY_RANGE) - Math.floor(ENTRY_RANGE / 2))];
  const paired = range(pairs).flatMap(() => {
    const [x, d] = [row(), 1 + Math.floor(random() * 3)];
    return [
      { x, y: 1 + d },
      { x, y: 1 - d },
    ];
  });
  const singles = range(k + Math.floor(random() * MAX_SINGLES)).map(() => ({ x: row(), y: 1 }));
  const all = [...paired, ...singles];
  return { columns: columnsOf(all.map(({ x }) => x)), ys: all.map(({ y }) => y), pairs };
}

const exactWaldOf = (covariance: WaldCovariance): unknown => covariance.exactWald;

const isNumError = (value: unknown): boolean => value === NUM_ERROR;

function generatedRule(random: Random, n: number): RobustType | ScoreRule {
  const choice = Math.floor(random() * 3);
  if (choice === 0) return pick(random, ROBUST_TYPES);
  if (choice === 1) return { kind: "hac", maxLags: 1, corrected: true };
  return { kind: "cluster", groups: range(n).map(() => Math.floor(random() * 3)), count: 3 };
}

describe("meanFitRankBound", () => {
  it("counts the distinct rows whose y is not the mean where the mean is exactly the fit", () => {
    const columns = [
      [1, 1, 1, 1, 1],
      [2, 2, 5, 7, 2],
    ];
    assert.equal(meanFitRankBound(columns, [0, 2, 1, 1, 2]), null);
    assert.equal(meanFitRankBound(columns, [0, 2, 1, 1, 1]), 1);
    assert.equal(meanFitRankBound(columns, [1, 1, 1, 1, 1]), 0);
  });

  it("is null without a constant column, or where y's mean is not exactly the fit", () => {
    assert.equal(meanFitRankBound([[2, 2, 5]], [0, 2, 1]), null);
    assert.equal(meanFitRankBound([[0, 0, 0]], [0, 2, 1]), null);
    assert.equal(
      meanFitRankBound(
        [
          [1, 1, 1],
          [1, 2, 3],
        ],
        [0, 2, 1],
      ),
      null,
    );
    // A constant column alone: every row is the same row, so any residuals span one direction.
    assert.equal(meanFitRankBound([[1, 1, 1, 1]], [0, 2, 1, 1 + 2 ** -52]), 1);
  });

  it("is null where the orthogonality check's products are past the work budget", () => {
    const x = range(WIDE_ROWS).map((i) => (i < 2 ? NARROWEST : WIDEST));
    const ys = x.map((value, i) => (i % 2 === 0 ? -value : value));
    assert.equal(meanFitRankBound([range(WIDE_ROWS).map(() => 1), x], ys), null);
  });

  it("reads only an unweighted refit, through its own design where it gives one", () => {
    const design = [[3, 3, 3]];
    assert.equal(sourceRankBound(design, [true], { kind: "refit", ys: [0, 2, 1] }), 1);
    assert.equal(sourceRankBound(design, [true], { kind: "refit", ys: [0, 2, 1], design: [[1, 2, 3]], powers: [0] }), null);
    assert.equal(sourceRankBound(design, [true], { kind: "given" }), null);
    assert.equal(sourceRankBound(design, [false], { kind: "refit", ys: [0, 2, 1] }), null);
  });
});

describe(`the bound never exceeds what the exact route decides (seed ${SEED})`, () => {
  it("bounds the active rows' rank, and every tested block wider than it is #NUM! on the exact route", () => {
    forTrials(SEED, TRIALS, (random) => {
      const { columns, ys } = meanFit(random);
      const where = `seed ${SEED} ${JSON.stringify({ columns, ys })}`;
      const bound = meanFitRankBound(columns, ys);
      assert.ok(bound !== null, where);
      const active = range(ys.length).filter((i) => ys[i] !== 1);
      assert.ok(
        bound >=
          exactRank(
            active.map((i) => columns.map((column) => BigInt(column[i] ?? 0))),
            columns.length,
          ),
        where,
      );
      if (
        exactRank(
          columnsOf(columns).map((row) => row.map(BigInt)),
          columns.length,
        ) < columns.length
      )
        return;
      const rule = generatedRule(random, ys.length);
      const source = { kind: "refit" as const, ys };
      const residuals = ys.map((y) => y - 1);
      const covariance =
        typeof rule === "string" ? robustCovariance(columns, residuals, false, rule, source) : scoreCovariance(columns, residuals, false, rule, source);
      if (!Array.isArray(covariance)) return;
      range(columns.length)
        .filter((first) => columns.length - first > bound)
        .forEach((first) =>
          assert.ok(
            isNumError(
              waldF(
                range(columns.length).map(() => 1),
                covariance,
                first,
              ),
            ),
            `${where} first ${first}`,
          ),
        );
    });
  });
});

const columnName = (index: number): string =>
  index < LETTERS ? String.fromCharCode("A".charCodeAt(0) + index) : columnName(Math.floor(index / LETTERS) - 1) + columnName(index % LETTERS);

function panelRows(k: number): number[][] {
  const repeated = k - SPARSE_SHORTFALL;
  return range(PANEL_ROWS).map((i) => {
    const place = i < 2 * repeated ? Math.floor(i / 2) : i - repeated;
    return [i < 2 * repeated ? 2 * (i % 2) : 1, ...range(k).map((j) => (j === 0 ? 1 : Math.cos(j * (1 + place)))), i + 1];
  });
}

const panelF = (k: number, type: string): unknown[] => {
  const [last, entities] = [columnName(k), columnName(k + 1)];
  const formula = `=PANELOLS(A1:A${PANEL_ROWS},B1:${last}${PANEL_ROWS},${entities}1:${entities}${PANEL_ROWS},,FALSE,FALSE,FALSE,"${type}")`;
  const rows = spilledBeside(formula, panelRows(k));
  return ["F-statistic", "Prob (F-statistic)"].map((name) => rows.find((row) => row[0] === name)?.[1]);
};

describe("the robust Wald F past the exact scores' budget (#643)", () => {
  it("is #NUM! for the pooled PANELOLS whose repeated rows' residuals cancel, and the unadjusted F stays a number", () => {
    PANEL_SIZES.forEach((k) => {
      assert.deepEqual(panelF(k, "robust"), ["#NUM!", "#NUM!"], `${k}`);
      panelF(k, "unadjusted").forEach((value) => assert.equal(typeof value, "number", `${k}`));
    });
  });

  it("is #NUM! for the same design read through HC and HAC directly, past the exact scores' budget", () => {
    PANEL_SIZES.filter((k) => k >= MIN_PAST_SCORES_BUDGET).forEach((k) => {
      const rows = panelRows(k);
      const ys = rows.map((row) => row[0] ?? 0);
      const columns = columnsOf(rows.map((row) => row.slice(1, k + 1)));
      const source = { kind: "refit" as const, ys };
      const residuals = ys.map((y) => y - 1);
      const hc = robustCovariance(columns, residuals, false, "hc1", source);
      const hac = scoreCovariance(columns, residuals, false, { kind: "hac", maxLags: 1, corrected: true }, source);
      [hc, hac].forEach((covariance) => {
        assert.ok(Array.isArray(covariance), `${k}`);
        assert.equal(exactWaldOf(covariance), undefined, `${k}`);
        assert.equal(
          waldF(
            range(k).map(() => 1),
            covariance,
            1,
          ),
          NUM_ERROR,
          `${k}`,
        );
      });
    });
  });

  it("keeps an ordinary full-precision fit's F", () => {
    const random = forTrialsRandom();
    WIDE_FITS.forEach(([k = 0, n = 0]) => {
      const design = range(k).map((j) => range(n).map(() => (j === 0 ? 1 : random() * 2 - 1)));
      const ys = range(n).map(() => random());
      const covariance = robustCovariance(design, ys, false, "hc0", { kind: "refit", ys });
      assert.ok(Array.isArray(covariance));
      const f = waldF(
        range(k).map(() => 1),
        covariance,
        1,
      );
      assert.ok(typeof f === "number" && f > 0, `${k} ${n}`);
    });
  });
});

describe("the robust doubles' F guard", () => {
  it("answers a positive definite block's F however close to singular, 0 for coefficients 0, and #NUM! when negative", () => {
    const nearSingular = () => [
      [3, 3],
      [3, 3 + NEAR_SINGULAR_STEP],
    ];
    assert.equal(waldF([0, 1], withRobustDoubles(nearSingular(), null), 0), 1 / (2 * NEAR_SINGULAR_STEP));
    assert.equal(waldF([0, 0], withRobustDoubles(nearSingular(), null), 0), 0);
    const indefinite = () => [
      [1, 0],
      [0, -1],
    ];
    assert.equal(waldF([0, 1], withRobustDoubles(indefinite(), null), 0), NUM_ERROR);
    assert.equal(waldF([0, 1], indefinite(), 0), -1 / 2);
    const overflowing = [HUGE_COEFFICIENT, HUGE_COEFFICIENT];
    assert.equal(waldF(overflowing.slice(1), withRobustDoubles([[1]], null), 0), NUM_ERROR);
    assert.equal(waldF(overflowing.slice(1), [[1]], 0), Infinity);
    assert.equal(waldF(overflowing, withRobustDoubles(indefinite(), null), 0), NUM_ERROR);
    assert.ok(Number.isNaN(waldF(overflowing, indefinite(), 0)));
  });
});

/** One seeded generator for the fixed wide fits, so their designs do not change between runs. */
function forTrialsRandom(): Random {
  const state = { seed: 7 };
  return () => {
    state.seed = (Math.imul(state.seed, 1664525) + 1013904223) >>> 0;
    return state.seed / 2 ** 32;
  };
}
