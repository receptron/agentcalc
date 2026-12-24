// GLM's IRLS over repeated design rows merged (glm-rows-math.ts), and over weights far from 1: a group of one x whose
// signed outcomes cancel, many copies of a few rows, and weights whose sums pass the doubles while the answer fits.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { mergedRows } from "../../src/engine/functions/glm-rows-math.ts";
import type { CellValue } from "../../src/engine/types.ts";

// Outcomes and weights no merge may round: a single row keeps its own outcome, not y·w/w.
const LONE_OUTCOMES = [0.1, 0.7, 0.3];
const LONE_WEIGHTS = [3, 7, 0.1];
const ONE_COLUMN = [[1, 2, 3]];
// Two rows of one x whose outcomes cancel exactly only when summed before a mean is taken from them.
const CANCELLING_OUTCOMES = [1e300, 1, -1e300];
const BINOMIAL_SHARES = [0.5, 0.25];
const BINOMIAL_TRIALS = [2, 4];
// #535's round-8 group: y = −1 and 1 at x = s, whose mean 0 a log or inverse link reaches only at an infinite predictor.
const SCALES = [1, 3, 1e-6, 1e6];
const ZERO_MEAN_GROUP = [-1, 1];
const POSITIVE_GROUP = [-1, 1.5];
const BASE_OUTCOME = 4;
// The positive group's mean 0.25 against the base's 4: log slope·s = ln(1/16), inverse slope·s = 4 − 1/4.
const LOG_SLOPE = Math.log(1 / 16);
const INVERSE_SLOPE = 3.75;
const RELATIVE_TOLERANCE = 1e-12;
// The existing Gaussian OLS rows, copied many times over.
const OLS_ROWS = [
  [1, 0],
  [0, 3],
  [5, 6],
  [6, 9],
  [8, 12],
];
const COPIES = 1000;
// Outcomes whose weights pass the doubles in one unit of x and not another: Gaussian inverse at u·[1, 2, 3] and
// Poisson identity at v·[1, 2, 3], one column of s, no constant.
const HUGE_OUTCOME = 3e76;
const TINY_OUTCOME = 5e-308;
const WEIGHT_SCALES = [1, 2, 3, 4, 1e-100, 1e100];
const SQRT_THREE = Math.sqrt(3);

const isNear = (value: CellValue | undefined, reference: number): boolean =>
  typeof value === "number" && Math.abs(value - reference) <= RELATIVE_TOLERANCE * Math.abs(reference);

const slopeRow = (formula: string, rows: number[][]): CellValue[] => spilledBeside(formula, rows).find((row) => row[0] === "x1") ?? [];

describe("GLM's repeated design rows merged", () => {
  it("leaves rows that do not repeat exactly as they are", () => {
    assert.deepEqual(mergedRows(LONE_OUTCOMES, LONE_WEIGHTS, ONE_COLUMN), { ys: LONE_OUTCOMES, weights: LONE_WEIGHTS, design: ONE_COLUMN, counts: [1, 1, 1] });
  });

  it("merges each repeated row into its first, summing its weights and outcomes exactly", () => {
    assert.deepEqual(mergedRows(CANCELLING_OUTCOMES, [1, 1, 1], [[2, 5, 2]]), { ys: [0, 1], weights: [2, 1], design: [[2, 5]], counts: [2, 1] });
    assert.deepEqual(mergedRows(BINOMIAL_SHARES, BINOMIAL_TRIALS, [[1, 1]]), { ys: [1 / 3], weights: [6], design: [[1]], counts: [2] });
  });

  it("compares whole design rows and merges nothing from no rows", () => {
    assert.deepEqual(
      mergedRows(
        [1, 2],
        [1, 1],
        [
          [1, 1],
          [0, 1],
        ],
      ).counts,
      [1, 1],
    );
    assert.deepEqual(mergedRows([], [], [[]]), { ys: [], weights: [], design: [[]], counts: [] });
  });
});

const groupRows = (group: readonly number[], scale: number): number[][] => [[BASE_OUTCOME, 0], [BASE_OUTCOME, 0], ...group.map((y) => [y, scale])];

describe("GLM's Gaussian log and inverse fits over a group that cancels", () => {
  it("is #NUM! for a group whose mean 0 only an infinite predictor reaches, in any units", () => {
    ["log", "inverse"].forEach((link) =>
      SCALES.forEach((scale) =>
        assert.equal(spilledBeside(`=GLM(A1:A4,B1:B4,"gaussian","${link}")`, groupRows(ZERO_MEAN_GROUP, scale))[0]?.[0], "#NUM!", `${link} at ${scale}`),
      ),
    );
  });

  it("still fits a group whose mean is positive", () => {
    SCALES.forEach((scale) => {
      const rows = groupRows(POSITIVE_GROUP, scale);
      const [log, inverse] = ["log", "inverse"].map((link) => slopeRow(`=GLM(A1:A4,B1:B4,"gaussian","${link}")`, rows)[1]);
      assert.ok(isNear(Number(log) * scale, LOG_SLOPE) && isNear(Number(inverse) * scale, INVERSE_SLOPE), `${scale}: ${log}, ${inverse}`);
    });
  });

  it("fits many copies of a few rows as it fits the rows once", () => {
    const formula = (rows: number): string => `=GLM(A1:A${rows},B1:B${rows},"gaussian","identity")`;
    const once = slopeRow(formula(OLS_ROWS.length), OLS_ROWS)[1];
    const copied = slopeRow(formula(OLS_ROWS.length * COPIES), Array.from({ length: COPIES }, () => OLS_ROWS).flat())[1];
    assert.ok(typeof once === "number" && isNear(copied, once), `${copied} against ${once}`);
  });
});

describe("GLM's fits whose weights pass the doubles", () => {
  it("answers Gaussian inverse's closed form 1/(2us) and SE 1/(4√3·us) in any units", () => {
    WEIGHT_SCALES.forEach((scale) => {
      const [, coefficient, error] = slopeRow(
        `=GLM(A1:A3,B1:B3,"gaussian","inverse",FALSE)`,
        [1, 2, 3].map((k) => [HUGE_OUTCOME * k, scale]),
      );
      const expected = 1 / (2 * HUGE_OUTCOME * scale);
      assert.ok(isNear(coefficient, expected) && isNear(error, expected / (2 * SQRT_THREE)), `${scale}: ${coefficient}, ${error}`);
    });
  });

  it("answers Poisson identity's closed form 2v/s and SE √(2v/3)/s in any units", () => {
    WEIGHT_SCALES.forEach((scale) => {
      const [, coefficient, error] = slopeRow(
        `=GLM(A1:A3,B1:B3,"poisson","identity",FALSE)`,
        [1, 2, 3].map((k) => [TINY_OUTCOME * k, scale]),
      );
      const ok = (isNear(coefficient, (2 * TINY_OUTCOME) / scale) || coefficient === 0) && isNear(error, Math.sqrt((2 * TINY_OUTCOME) / 3) / scale);
      assert.ok(ok, `${scale}: ${coefficient}, ${error}`);
    });
  });
});
