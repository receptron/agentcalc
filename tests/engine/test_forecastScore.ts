// FORECAST.SCORE and DM.TEST: worked examples, the arguments and their refusals, the pure rules, and generated
// properties (seed printed; FORECAST_SCORE_SEED reruns one).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NA_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { defaultLags, dieboldMariano } from "../../src/engine/functions/dm-test-math.ts";
import { forecastScore, intervalBounds, pointColumns, trainingPoints, type ForecastMetric } from "../../src/engine/functions/forecast-score-math.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { forTrials, type Random } from "./seededRandom.ts";

const ACTUAL = [1, 2, 3, 4];
const FORECAST = [1, 3, 3, 2];
const LOWER = [0, 1.5, 3.5, 3];
const UPPER = [2, 2.5, 4.5, 5];
const TRAIN = [1, 2, 4, 7];
const ROWS: StoredCellValue[][] = ACTUAL.map((value, row) => [value, FORECAST[row] ?? 0, LOWER[row] ?? 0, UPPER[row] ?? 0, TRAIN[row] ?? 0]);

const answer = (formula: string, rows: StoredCellValue[][] = ROWS): CellValue => spilledBeside(formula, rows)[0]?.[0] ?? "";
const score = (metric: string, rest = ""): CellValue => answer(`=FORECAST.SCORE(A1:A4,B1:B4,"${metric}"${rest})`);
const interval = (metric: string, rest = ""): CellValue => answer(`=FORECAST.SCORE(A1:A4,C1:D4,"${metric}"${rest})`);

describe("FORECAST.SCORE on a worked example", () => {
  it("scales mase and rmsse by the training series' naive errors", () => {
    assert.equal(score("mase", ",E1:E4"), 0.75 / 2);
    assert.equal(score("rmsse", ",E1:E4"), Math.sqrt(1.25 / (14 / 3)));
    assert.equal(score("mase", ",E1:E4,2"), 0.75 / 4);
  });

  it("answers smape, wape and the pinball loss", () => {
    assert.equal(score("smape"), (1 / 5 + 2 / 6) / 4);
    assert.equal(score("wape"), 3 / 10);
    assert.equal(score("pinball"), 0.375);
    assert.equal(score("PINBALL", ",,,0.9"), 0.475);
  });

  it("scores an interval's coverage and Winkler score", () => {
    assert.equal(interval("coverage"), 0.75);
    assert.equal(interval("winkler"), (2 + 1 + 1 + 2 + (2 / (1 - 0.95)) * 0.5) / 4);
    assert.equal(interval("winkler", ",,,0.5"), (6 + 4 * 0.5) / 4);
  });

  it("reads an interval laid out as two rows", () => {
    const rows: StoredCellValue[][] = [ACTUAL, LOWER, UPPER];
    assert.equal(answer(`=FORECAST.SCORE(A1:D1,A2:D3,"coverage")`, rows), 0.75);
  });
});

describe("FORECAST.SCORE's arguments", () => {
  it("refuses an unknown metric, an interval of another shape and a left-out train", () => {
    assert.equal(score("mse"), "#VALUE!");
    assert.equal(interval("smape"), "#N/A");
    assert.equal(score("coverage"), "#N/A");
    assert.equal(score("mase"), "#N/A");
  });

  it("refuses a season or a quantile out of range", () => {
    ["0", "1.5", "-1"].forEach((season) => assert.equal(score("mase", `,E1:E4,${season}`), "#NUM!"));
    ["-0.1", "1.1"].forEach((q) => assert.equal(score("pinball", `,,,${q}`), "#NUM!"));
    ["0", "1"].forEach((level) => assert.equal(interval("winkler", `,,,${level}`), "#NUM!"));
    assert.equal(score("pinball", ",,,0"), 0.25);
  });

  it("is #DIV/0! for a zero scale and 0 for smape's 0/0", () => {
    assert.equal(score("mase", ",E1:E4,4"), "#DIV/0!");
    assert.equal(
      answer(`=FORECAST.SCORE(A1:A2,B1:B2,"wape")`, [
        [0, 1],
        [0, 2],
      ]),
      "#DIV/0!",
    );
    assert.equal(
      answer(`=FORECAST.SCORE(A1:A2,B1:B2,"smape")`, [
        [0, 0],
        [1, 3],
      ]),
      0.5 / 2,
    );
  });
});

describe("FORECAST.SCORE's data", () => {
  it("leaves out a pair with a blank cell and a training point that is blank", () => {
    const rows: StoredCellValue[][] = [
      [1, 1, 1],
      [2, "", 2],
      [3, 4, ""],
      [4, 5, 5],
    ];
    assert.equal(answer(`=FORECAST.SCORE(A1:A4,B1:B4,"mase",C1:C4)`, rows), (0 + 1 + 1) / 3);
  });

  it("answers an error cell, lists of different lengths, no pair and text", () => {
    assert.equal(
      answer(`=FORECAST.SCORE(A1:A2,B1:B2,"smape")`, [
        [1, "=NA()"],
        [2, 2],
      ]),
      "#N/A",
    );
    assert.equal(
      answer(`=FORECAST.SCORE(A1:A3,B1:B2,"smape")`, [
        [1, 1],
        [2, 2],
        [3, 3],
      ]),
      "#N/A",
    );
    assert.equal(
      answer(`=FORECAST.SCORE(A1:A2,B1:B2,"smape")`, [
        [1, ""],
        ["", 2],
      ]),
      "#CALC!",
    );
    assert.equal(
      answer(`=FORECAST.SCORE(A1:A2,B1:B2,"smape")`, [
        [1, "x"],
        [2, 2],
      ]),
      "#VALUE!",
    );
    assert.equal(
      answer(`=FORECAST.SCORE(A1:A2,B1:B2,"mase",C1:C2)`, [
        [1, 1, "x"],
        [2, 2, 3],
      ]),
      "#VALUE!",
    );
  });
});

const DM_ROWS: StoredCellValue[][] = [
  [1, 1.2, 0.8],
  [2, 1.9, 2.6],
  [3, 3.3, 2.5],
  [4, 4.1, 3.5],
  [5, 4.6, 5.9],
];
const dm = (rest = "", rows = DM_ROWS): CellValue[][] => spilledBeside(`=DM.TEST(A1:A${rows.length},B1:B${rows.length},C1:C${rows.length}${rest})`, rows);

describe("DM.TEST", () => {
  it("spills statistic, pvalue and lags beside their names (statsmodels 0.15.0)", () => {
    const result = dm();
    assert.deepEqual(
      result.map((row) => row[0]),
      ["statistic", "pvalue", "lags"],
    );
    assert.equal(result[2]?.[1], 2);
    const harvey = dm(',1,"mse",TRUE');
    const factor = Math.sqrt((5 + 1 - 2) / 5);
    assert.ok(Math.abs(Number(harvey[0]?.[1]) - factor * Number(result[0]?.[1])) < 1e-15);
  });

  it("refuses a horizon below 1, a loss of no power and an unknown loss", () => {
    assert.deepEqual(dm(",0"), [["#NUM!"]]);
    assert.deepEqual(dm(",1,0"), [["#NUM!"]]);
    assert.deepEqual(dm(',1,"mse2"'), [["#VALUE!"]]);
  });

  it("is #DIV/0! for a differential of no spread and mape at an actual of 0", () => {
    assert.deepEqual(
      dm("", [
        [1, 1, 1],
        [2, 2, 2],
        [3, 3, 3],
      ]),
      [["#DIV/0!"]],
    );
    assert.deepEqual(
      dm(',1,"mape"', [
        [0, 1, 2],
        [2, 2, 3],
        [3, 1, 3],
      ]),
      [["#DIV/0!"]],
    );
  });

  it("names numpy's lags: ⌈n^⅓⌉ as n ** (1/3) rounds it, or h − 1", () => {
    assert.equal(defaultLags(8, 1), 2);
    assert.equal(defaultLags(27, 1), 3);
    assert.equal(defaultLags(64, 1), 4);
    assert.equal(defaultLags(27, 7), 6);
  });
});

const SEED = Number(process.env["FORECAST_SCORE_SEED"] ?? Date.now() % 1000000);
const METRICS: ForecastMetric[] = ["mase", "rmsse", "smape", "wape", "pinball", "coverage", "winkler"];

const drawn = (random: Random, count: number, scale: number): number[] => Array.from({ length: count }, () => scale * (random() * 10 - 2));

describe(`FORECAST.SCORE and DM.TEST on generated series (seed ${SEED})`, () => {
  it("bounds smape and coverage to [0, 1] and halves mae as pinball at 0.5", () => {
    forTrials(SEED, 200, (random) => {
      const count = 1 + Math.floor(random() * 20);
      const points = { actual: drawn(random, count, 1), forecast: drawn(random, count, 1), upper: drawn(random, count, 1) };
      const options = { train: drawn(random, 10, 1), season: 1, q: 0.5 };
      const smape = forecastScore("smape", points, options);
      assert.ok(typeof smape === "number" && smape >= 0 && smape <= 1);
      const coverage = forecastScore("coverage", points, options);
      assert.ok(typeof coverage === "number" && coverage >= 0 && coverage <= 1);
      const mae = points.actual.reduce((sum, value, at) => sum + Math.abs(value - (points.forecast[at] ?? 0)), 0) / count;
      assert.ok(Math.abs(Number(forecastScore("pinball", points, options)) - mae / 2) <= 1e-12 * Math.max(1, mae));
    });
  });

  it("scales each metric by its degree, and the DM statistic not at all, for data far from 1", () => {
    forTrials(SEED + 1, 50, (random) => {
      const count = 3 + Math.floor(random() * 20);
      const base = { actual: drawn(random, count, 1), forecast: drawn(random, count, 1), upper: drawn(random, count, 1) };
      const train = drawn(random, 12, 1);
      const big = 2 ** 900;
      const scaled = { actual: base.actual.map((v) => v * big), forecast: base.forecast.map((v) => v * big), upper: base.upper.map((v) => v * big) };
      METRICS.forEach((metric) => {
        const plain = forecastScore(metric, base, { train, season: 1, q: 0.5 });
        const far = forecastScore(metric, scaled, { train: train.map((v) => v * big), season: 1, q: 0.5 });
        const degree = metric === "pinball" || metric === "winkler" ? big : 1;
        assert.equal(far, typeof plain === "number" ? plain * degree : plain, metric);
      });
      const second = drawn(random, count, 1);
      const near = dieboldMariano(base.actual, base.forecast, second, 1, "mse", false);
      const far = dieboldMariano(
        scaled.actual,
        scaled.forecast,
        second.map((v) => v * big),
        1,
        "mse",
        false,
      );
      assert.deepEqual(far, near);
    });
  });
});

describe("the pure readers", () => {
  it("pairs columns, reads bounds and training points", () => {
    assert.deepEqual(
      pointColumns([
        [1, "", 3],
        [4, 5, 6],
      ]),
      [
        [1, 3],
        [4, 6],
      ],
    );
    assert.deepEqual(
      intervalBounds([
        [1, 2],
        [3, 4],
        [5, 6],
      ]),
      [
        [1, 3, 5],
        [2, 4, 6],
      ],
    );
    assert.deepEqual(intervalBounds([[1, 2, 3]]), NA_ERROR);
    assert.deepEqual(intervalBounds([]), NA_ERROR);
    assert.deepEqual(trainingPoints([1, "", 3]), [1, null, 3]);
    assert.equal(trainingPoints([1, true]), VALUE_ERROR);
  });
});
