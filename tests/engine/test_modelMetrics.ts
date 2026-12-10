// CONFUSION.MATRIX, CLASSIFICATION.SCORE, ROC.AUC and REGRESSION.SCORE, which Excel and Google Sheets
// do not have. Checked against scikit-learn 1.9.0 (fixtures/model-metrics-reference.json, from
// tests/tools/generate_model_metrics_reference.py), the argument rules both ways, and generated inputs
// against properties the metrics must hold. Generated cases print their seed; rerun one with
// MODEL_METRICS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import { asWritten, isTableCase, type ReferenceCell } from "./referenceTableCase.ts";
import { classificationScore, confusionMatrix, rocAuc } from "../../src/engine/functions/classification-metrics-math.ts";
import { regressionScore, type RegressionMetric } from "../../src/engine/functions/regression-metrics-math.ts";
import { metricPairs } from "../../src/engine/functions/metric-pairs-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";

const RELATIVE_TOLERANCE = 1e-12;

const answer = (formula: string, rows: StoredCellValue[][] = [[""]]): CellValue[][] => asWritten(spilledBeside(formula, rows));
const one = (formula: string, rows?: StoredCellValue[][]): CellValue => answer(formula, rows)[0]?.[0] ?? "";

const near = (actual: CellValue | undefined, expected: ReferenceCell): boolean =>
  typeof expected === "number" && typeof actual === "number" ? Math.abs(actual - expected) <= RELATIVE_TOLERANCE * Math.abs(expected) : actual === expected;

describe("the model metrics against scikit-learn", () => {
  referenceCases("model-metrics-reference.json", isTableCase).forEach(({ formula, rows, expected }) =>
    it(`${formula} over ${rows.length} rows`, () => {
      const actual = answer(formula, rows);
      const wanted = typeof expected === "string" ? [[expected]] : expected;
      assert.equal(actual.length, wanted.length, `${formula}: ${JSON.stringify(actual)}`);
      wanted.forEach((row, r) =>
        row.forEach((cell, c) => assert.ok(near(actual[r]?.[c], cell), `${formula} [${r},${c}]: ${String(actual[r]?.[c])} vs ${cell}`)),
      );
    }),
  );
});

describe("the issue's examples (scikit-learn 1.9.0)", () => {
  const actual = "{1;0;1;1;0;1}";
  const predicted = "{1;0;0;1;1;1}";

  it("scores a binary classification", () => {
    assert.deepEqual(answer(`=CONFUSION.MATRIX(${actual}, ${predicted})`), [
      [1, 1],
      [1, 3],
    ]);
    ["precision", "recall", "f1"].forEach((metric) => assert.equal(one(`=CLASSIFICATION.SCORE(${actual}, ${predicted}, "${metric}")`), 0.75));
    assert.equal(one(`=CLASSIFICATION.SCORE(${actual}, ${predicted})`), 4 / 6);
  });

  it("answers scikit-learn's documented ROC AUC and regression examples", () => {
    assert.equal(one("=ROC.AUC({0;0;1;1}, {0.1;0.4;0.35;0.8})"), 0.75);
    assert.equal(one('=REGRESSION.SCORE({3;-0.5;2;7}, {2.5;0;2;8}, "mae")'), 0.5);
    assert.equal(one('=REGRESSION.SCORE({3;-0.5;2;7}, {2.5;0;2;8}, "rmse")'), 0.6123724356957945);
    assert.equal(one("=REGRESSION.SCORE({3;-0.5;2;7}, {2.5;0;2;8})"), 0.9486081370449679);
    assert.equal(one('=REGRESSION.SCORE({1;2;4}, {1.1;1.8;5}, "mape")'), 0.15000000000000002);
  });
});

describe("the model metrics' arguments", () => {
  it("reads the metric in any case, the default when left out, and #VALUE! for any other", () => {
    assert.equal(one('=CLASSIFICATION.SCORE({1;0}, {1;1}, "ACCURACY")'), one("=CLASSIFICATION.SCORE({1;0}, {1;1},)"));
    assert.equal(one('=REGRESSION.SCORE({1;2;4}, {1;2;5}, "R2")'), one("=REGRESSION.SCORE({1;2;4}, {1;2;5})"));
    assert.equal(one('=CLASSIFICATION.SCORE({1;0}, {1;1}, "auc")'), "#VALUE!");
    assert.equal(one('=REGRESSION.SCORE({1;2}, {1;2}, "mse")'), "#VALUE!");
    assert.equal(one("=REGRESSION.SCORE({1;2}, {1;2}, 1)"), "#VALUE!");
    assert.equal(one("=CLASSIFICATION.SCORE({1;0}, {1;1}, NA())"), "#N/A");
  });

  it("pairs the lists by position, #N/A for different lengths (an error cell first, as RSQ), and reads a block row by row", () => {
    assert.equal(one("=CLASSIFICATION.SCORE({1;0;1}, {1;0})"), "#N/A");
    assert.equal(
      one("=CLASSIFICATION.SCORE(A1:A2, B1:B3)", [
        ["=1/0", 1],
        [1, 2],
        ["", 3],
      ]),
      "#DIV/0!",
    );
    assert.equal(one("=REGRESSION.SCORE({1,2;3,4}, {1;2;3;5})", [[""]]), one("=REGRESSION.SCORE({1;2;3;4}, {1;2;3;5})"));
    assert.equal(one("=CLASSIFICATION.SCORE(1, 1)"), 1);
  });

  it("leaves out a pair with a blank cell, answers an error cell, and is #CALC! with no pair", () => {
    const rows = [
      [1, 1],
      [0, ""],
      ["", 0],
      [0, 1],
    ];
    assert.equal(one("=CLASSIFICATION.SCORE(A1:A4, B1:B4)", rows), 0.5);
    assert.equal(
      one("=CLASSIFICATION.SCORE(A1:A2, B1:B2)", [
        [1, "=1/0"],
        [0, 0],
      ]),
      "#DIV/0!",
    );
    assert.equal(
      one("=ROC.AUC(A1:A2, B1:B2)", [
        [1, "=NA()"],
        [0, 0],
      ]),
      "#N/A",
    );
    assert.equal(
      one("=CONFUSION.MATRIX(A1:A2, B1:B2)", [
        ["", 1],
        [0, ""],
      ]),
      "#CALC!",
    );
  });

  it("reads TRUE and FALSE as 1 and 0, text without regard to case, numbers before text", () => {
    assert.deepEqual(answer("=CONFUSION.MATRIX({TRUE;FALSE;1}, {1;0;FALSE})"), answer("=CONFUSION.MATRIX({1;0;1}, {1;0;0})"));
    assert.equal(one('=CLASSIFICATION.SCORE({"Spam";"ham"}, {"spam";"HAM"})'), 1);
    assert.deepEqual(answer('=CONFUSION.MATRIX({"b";2;"a"}, {"a";2;"B"})'), [
      [1, 0, 0],
      [0, 0, 1],
      [0, 1, 0],
    ]);
  });

  it("is #VALUE! for a label other than 0 and 1 in precision, recall, f1 and ROC.AUC, and for numbers that are not", () => {
    ["precision", "recall", "f1"].forEach((metric) => assert.equal(one(`=CLASSIFICATION.SCORE({1;2}, {1;1}, "${metric}")`), "#VALUE!"));
    assert.equal(one('=CLASSIFICATION.SCORE({"a";"b"}, {"a";"a"}, "f1")'), "#VALUE!");
    assert.equal(one("=ROC.AUC({0;2}, {0.1;0.2})"), "#VALUE!");
    assert.equal(one('=ROC.AUC({0;1}, {0.1;"x"})'), "#VALUE!");
    assert.equal(one('=REGRESSION.SCORE({1;"2"}, {1;2})'), "#VALUE!");
    assert.equal(one("=REGRESSION.SCORE({1;2}, {TRUE;2})"), "#VALUE!");
  });

  it("is #DIV/0! where a metric's denominator is 0", () => {
    assert.equal(one('=CLASSIFICATION.SCORE({1;0}, {0;0}, "precision")'), "#DIV/0!");
    assert.equal(one('=CLASSIFICATION.SCORE({0;0}, {1;0}, "recall")'), "#DIV/0!");
    assert.equal(one('=CLASSIFICATION.SCORE({0;0}, {0;0}, "f1")'), "#DIV/0!");
    assert.equal(one('=CLASSIFICATION.SCORE({1;0}, {0;0}, "f1")'), 0);
    assert.equal(one("=ROC.AUC({1;1}, {0.1;0.2})"), "#DIV/0!");
    assert.equal(one("=REGRESSION.SCORE({2;2}, {2;2})"), "#DIV/0!");
    assert.equal(one('=REGRESSION.SCORE({0;1}, {1;1}, "mape")'), "#DIV/0!");
  });

  it("divides mape by each actual itself, a tiny one too, where scikit-learn raises it to machine epsilon", () => {
    assert.equal(one('=REGRESSION.SCORE({1E-20;1}, {0;1}, "mape")'), 0.5);
  });

  it("scores data near the ends of the number range without overflow, and is #NUM! for an answer past it", () => {
    assert.equal(one('=REGRESSION.SCORE({1E300;-1E300}, {-1E300;1E300}, "rmse")'), 2e300);
    assert.ok(near(one('=REGRESSION.SCORE({1E200;0}, {0;0}, "rmse")'), 1e200 / Math.SQRT2));
    assert.ok(near(one('=REGRESSION.SCORE({1E-200;0}, {0;0}, "rmse")'), 1e-200 / Math.SQRT2));
    assert.equal(one('=REGRESSION.SCORE({1E308;-1E308}, {-1E308;1E308}, "r2")'), -3);
    assert.equal(one('=REGRESSION.SCORE({1E308;-1E308}, {-1E308;1E308}, "mae")'), "#NUM!");
  });

  it("is refused with too few or too many arguments", () => {
    assert.equal(one("=CONFUSION.MATRIX({1;0})"), "#ERROR!");
    assert.equal(one("=ROC.AUC({1;0}, {1;0}, 1)"), "#ERROR!");
    assert.equal(one('=REGRESSION.SCORE({1;2}, {1;2}, "r2", 1)'), "#ERROR!");
  });
});

const SEED = Number(process.env["MODEL_METRICS_SEED"] ?? Date.now() % 1_000_000);
const GENERATED = 300;
const LONGEST = 30;
const SCORE_STEPS = 10;

const binaryList = (random: Random, length: number): number[] => Array.from({ length }, () => (random() < 0.5 ? 0 : 1));
const lengthOf = (random: Random): number => 1 + Math.floor(random() * LONGEST);
const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);
const valueOf = (read: number | { code: string }): number => (typeof read === "number" ? read : Number.NaN);
const sameOrBothNaN = (left: number, right: number): boolean => left === right || (Number.isNaN(left) && Number.isNaN(right));
// Powers of two far past the range pairScale leaves alone, and one inside it.
const SCALES = [2 ** 900, 2 ** -900, 2 ** 10];

describe(`the model metrics over generated inputs (seed ${SEED})`, () => {
  const random = seededRandom(SEED);
  const cases = Array.from({ length: GENERATED }, () => {
    const length = lengthOf(random);
    return {
      actual: binaryList(random, length),
      predicted: binaryList(random, length),
      scores: Array.from({ length }, () => Math.floor(random() * SCORE_STEPS)),
    };
  });

  it("counts every pair once in the confusion matrix, its diagonal the accuracy, its transpose the swapped lists", () => {
    cases.forEach(({ actual, predicted }) => {
      const matrix = confusionMatrix(actual, predicted);
      const swapped = confusionMatrix(predicted, actual);
      assert.ok(!isSpreadsheetErrorValue(matrix) && !isSpreadsheetErrorValue(swapped));
      assert.equal(sum(matrix.flat()), actual.length);
      assert.equal(sum(matrix.map((row, index) => row[index] ?? 0)) / actual.length, classificationScore(actual, predicted, "accuracy"));
      assert.deepEqual(
        swapped,
        matrix[0]?.map((_, column) => matrix.map((row) => row[column])),
      );
    });
  });

  it("gives f1 as the harmonic mean of precision and recall wherever they are defined", () => {
    cases.forEach(({ actual, predicted }) => {
      const [precision, recall, f1] = (["precision", "recall", "f1"] as const).map((metric) => valueOf(classificationScore(actual, predicted, metric)));
      if (Number.isNaN(precision) || Number.isNaN(recall) || precision + recall === 0) return;
      assert.ok(Math.abs((f1 ?? 0) - (2 * precision * recall) / (precision + recall)) <= RELATIVE_TOLERANCE, JSON.stringify({ actual, predicted }));
    });
  });

  it("gives AUC(scores) + AUC(−scores) = 1, unchanged by a rising transform, within 0 and 1", () => {
    cases.forEach(({ actual, scores }) => {
      const auc = rocAuc(actual, scores);
      if (isSpreadsheetErrorValue(auc)) return assert.ok(actual.every((label) => label === actual[0]));
      assert.ok(auc >= 0 && auc <= 1);
      assert.equal(
        auc +
          valueOf(
            rocAuc(
              actual,
              scores.map((score) => -score),
            ),
          ),
        1,
      );
      assert.equal(
        rocAuc(
          actual,
          scores.map((score) => score * score * score),
        ),
        auc,
      );
    });
  });

  it("scores a perfect prediction r2 1 and errors 0, and keeps rmse at or above mae", () => {
    cases.forEach(({ scores, actual }) => {
      const values = scores.map((score, index) => score + (actual[index] ?? 0) / 2);
      const predicted = values.map((value, index) => value + (scores[index] ?? 0) / SCORE_STEPS);
      assert.equal(regressionScore(values, values, "mae"), 0);
      assert.equal(regressionScore(values, values, "rmse"), 0);
      const r2 = regressionScore(values, values, "r2");
      assert.ok(r2 === 1 || isSpreadsheetErrorValue(r2));
      assert.ok(valueOf(regressionScore(values, predicted, "rmse")) >= valueOf(regressionScore(values, predicted, "mae")) * (1 - RELATIVE_TOLERANCE));
    });
  });

  it("gives the same r2 and mape for data scaled by a power of two, and mae and rmse scaled by it", () => {
    cases.forEach(({ scores, actual }) => {
      const values = scores.map((score, index) => score + 1 + (actual[index] ?? 0) / 2);
      const predicted = values.map((value, index) => value + ((scores[index] ?? 0) - SCORE_STEPS / 2) / SCORE_STEPS);
      SCALES.forEach((scale) => {
        const scaled = (metric: RegressionMetric): number =>
          valueOf(
            regressionScore(
              values.map((v) => v * scale),
              predicted.map((v) => v * scale),
              metric,
            ),
          );
        const plain = (metric: RegressionMetric): number => valueOf(regressionScore(values, predicted, metric));
        (["r2", "mape"] as const).forEach((metric) => assert.ok(sameOrBothNaN(scaled(metric), plain(metric)), `${metric} ×${scale} ${JSON.stringify(values)}`));
        (["mae", "rmse"] as const).forEach((metric) => assert.ok(sameOrBothNaN(scaled(metric), plain(metric) * scale), `${metric} ×${scale}`));
      });
    });
  });

  it("pairs by position, drops a pair with a blank, and keeps the rest in order", () => {
    cases.forEach(({ actual, predicted }) => {
      const holed = actual.map((label, index) => (index % 3 === 0 ? "" : label));
      const pairs = metricPairs(holed, predicted);
      const kept = holed.flatMap((cell, index) => (cell === "" ? [] : [index]));
      if (kept.length === 0) return assert.equal(isSpreadsheetErrorValue(pairs) && pairs.code, "#CALC!");
      assert.deepEqual(pairs, { actual: kept.map((index) => actual[index]), predicted: kept.map((index) => predicted[index]) });
    });
  });
});
