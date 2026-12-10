// The second round of model metrics: CLASSIFICATION.SCORE's averages, "balanced_accuracy" and
// "mcc", COHEN.KAPPA, LOG.LOSS, BRIER.SCORE, AVERAGE.PRECISION and CLASSIFICATION.CURVE. Checked
// against scikit-learn 1.9.0 (fixtures/model-metrics-2-reference.json, from
// tests/tools/generate_model_metrics_2_reference.py), the issue's examples, the argument rules both
// ways, and generated inputs against properties the metrics must hold. Generated cases print their
// seed; rerun one with MODEL_METRICS_2_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer, matchesFixture, one, RELATIVE_TOLERANCE } from "./modelMetricsFixture.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";
import { classificationScore, confusionMatrix, rocAuc } from "../../src/engine/functions/classification-metrics-math.ts";
import { averagedScore, balancedAccuracy, cohenKappa, matthews } from "../../src/engine/functions/multiclass-metrics-math.ts";
import { averagePrecision, brierScore, classificationCurve, logLoss } from "../../src/engine/functions/probability-metrics-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import type { Label } from "../../src/engine/functions/metric-pairs-math.ts";

describe("the second round of model metrics against scikit-learn", () => matchesFixture("model-metrics-2-reference.json"));

const ANIMALS_ACTUAL = '{"cat";"dog";"bird";"cat";"dog";"bird";"cat"}';
const ANIMALS_PREDICTED = '{"cat";"bird";"bird";"cat";"dog";"dog";"dog"}';
const BINARY = "{0;1;1;0;1;0}";
const PROBABILITIES = "{0.1;0.8;0.6;0.3;0.9;0.7}";
const ISSUE_TOLERANCE = 1e-15;

const assertNear = (actual: CellValue, expected: number, label: string): void =>
  assert.ok(typeof actual === "number" && Math.abs(actual - expected) <= ISSUE_TOLERANCE, `${label}: ${String(actual)} vs ${expected}`);

const animalScore = (metric: string, average: string): CellValue =>
  one(`=CLASSIFICATION.SCORE(${ANIMALS_ACTUAL}, ${ANIMALS_PREDICTED}, "${metric}", "${average}")`);

describe("the issue's examples (scikit-learn 1.9.0)", () => {
  it("averages precision, recall and F1 over text classes", () => {
    const expected: [string, string, number][] = [
      ["precision", "macro", 0.611111111111111],
      ["recall", "macro", 0.5555555555555555],
      ["f1", "macro", 0.5666666666666668],
      ["precision", "weighted", 0.6666666666666667],
      ["recall", "weighted", 0.5714285714285714],
      ["f1", "weighted", 0.6],
      ["f1", "micro", 0.5714285714285714],
    ];
    expected.forEach(([metric, average, value]) => assertNear(animalScore(metric, average), value, `${metric} ${average}`));
  });

  it("answers balanced accuracy, Matthews and Cohen's kappa", () => {
    assertNear(one(`=CLASSIFICATION.SCORE(${ANIMALS_ACTUAL}, ${ANIMALS_PREDICTED}, "balanced_accuracy")`), 0.5555555555555555, "balanced");
    assertNear(one(`=CLASSIFICATION.SCORE(${ANIMALS_ACTUAL}, ${ANIMALS_PREDICTED}, "mcc")`), 0.375, "mcc");
    assertNear(one(`=COHEN.KAPPA(${ANIMALS_ACTUAL}, ${ANIMALS_PREDICTED})`), 0.36363636363636365, "kappa");
    [
      ["none", 0.5],
      ["linear", 0.625],
      ["quadratic", 0.75],
    ].forEach(([weights, value]) => assertNear(one(`=COHEN.KAPPA({1;2;3;2;1;3}, {1;3;3;2;2;3}, "${weights}")`), Number(value), String(weights)));
  });

  it("scores probabilities", () => {
    assertNear(one(`=LOG.LOSS(${BINARY}, ${PROBABILITIES})`), 0.41755632577675356, "log loss");
    assertNear(one(`=BRIER.SCORE(${BINARY}, ${PROBABILITIES})`), 0.13333333333333333, "brier");
    assertNear(one(`=AVERAGE.PRECISION(${BINARY}, ${PROBABILITIES})`), 0.9166666666666665, "average precision");
    assertNear(one(`=ROC.AUC(${BINARY}, ${PROBABILITIES})`), 0.888888888888889, "auc");
  });

  it("spills the ROC and precision-recall curves", () => {
    assert.deepEqual(answer(`=CLASSIFICATION.CURVE(${BINARY}, ${PROBABILITIES})`), [
      ["fpr", "tpr", "threshold"],
      [0, 0, ""],
      [0, 1 / 3, 0.9],
      [0, 2 / 3, 0.8],
      [1 / 3, 2 / 3, 0.7],
      [1 / 3, 1, 0.6],
      [1, 1, 0.1],
    ]);
    assert.deepEqual(answer(`=CLASSIFICATION.CURVE(${BINARY}, ${PROBABILITIES}, "pr")`), [
      ["precision", "recall", "threshold"],
      [0.5, 1, 0.1],
      [0.6, 1, 0.3],
      [0.75, 1, 0.6],
      [2 / 3, 2 / 3, 0.7],
      [1, 2 / 3, 0.8],
      [1, 1 / 3, 0.9],
      [1, 0, ""],
    ]);
  });
});

describe("the second round's arguments", () => {
  it("refuses an unknown average, weighting or curve, and binary scores of other labels", () => {
    assert.equal(one(`=CLASSIFICATION.SCORE(${ANIMALS_ACTUAL}, ${ANIMALS_PREDICTED}, "f1", "samples")`), "#VALUE!");
    assert.equal(one(`=CLASSIFICATION.SCORE(${ANIMALS_ACTUAL}, ${ANIMALS_PREDICTED}, "f1")`), "#VALUE!");
    assert.equal(one(`=CLASSIFICATION.SCORE(${ANIMALS_ACTUAL}, ${ANIMALS_PREDICTED}, "f1", "binary")`), "#VALUE!");
    assert.equal(one(`=COHEN.KAPPA(${ANIMALS_ACTUAL}, ${ANIMALS_PREDICTED}, "cubic")`), "#VALUE!");
    assert.equal(one(`=CLASSIFICATION.CURVE(${BINARY}, ${PROBABILITIES}, "det")`), "#VALUE!");
    assert.equal(one(`=CLASSIFICATION.SCORE({1;0}, {1;0}, "f1", "macro", 1)`), "#ERROR!");
    ["accuracy", "balanced_accuracy", "mcc"].forEach((metric) => {
      assert.equal(one(`=CLASSIFICATION.SCORE({0;1}, {0;1}, "${metric}", "samples")`), "#VALUE!", metric);
      assert.equal(one(`=CLASSIFICATION.SCORE({0;1}, {0;1}, "${metric}", "micro")`), 1, metric);
    });
  });

  it("reads the average case-blind and keeps the binary scores as before", () => {
    assert.equal(one('=CLASSIFICATION.SCORE({1;0;1;1;0;1}, {1;0;0;1;1;1}, "f1", "MACRO")'), 0.625);
    assert.equal(one('=CLASSIFICATION.SCORE({1;0;1;1;0;1}, {1;0;0;1;1;1}, "f1", "binary")'), 0.75);
    assert.equal(one('=CLASSIFICATION.SCORE({1;0;1;1;0;1}, {1;0;0;1;1;1}, "precision")'), 0.75);
    assert.equal(one('=CLASSIFICATION.SCORE({1;1}, {0;0}, "precision")'), "#DIV/0!");
    assert.equal(one('=CLASSIFICATION.SCORE({1;1}, {0;0}, "precision", "macro")'), 0);
  });

  it("answers scikit-learn's single-class cases", () => {
    assert.equal(one('=CLASSIFICATION.SCORE({1;1}, {1;1}, "mcc")'), 0);
    assert.equal(one("=COHEN.KAPPA({1;1}, {1;1})"), "#DIV/0!");
    assert.equal(one("=LOG.LOSS({1;1}, {0.9;0.8})"), "#DIV/0!");
    assert.ok(Math.abs(Number(one("=BRIER.SCORE({1;1}, {0.9;0.8})")) - 0.025) < ISSUE_TOLERANCE);
    assert.equal(one("=AVERAGE.PRECISION({0;0}, {0.2;0.3})"), "#DIV/0!");
    assert.equal(one("=AVERAGE.PRECISION({1;1}, {0.2;0.3})"), 1);
    assert.equal(one("=CLASSIFICATION.CURVE({1;1}, {0.2;0.3})"), "#DIV/0!");
    assert.equal(one('=CLASSIFICATION.CURVE({0;0}, {0.2;0.3}, "pr")'), "#DIV/0!");
    assert.deepEqual(answer('=CLASSIFICATION.CURVE({1;1}, {0.2;0.3}, "pr")'), [
      ["precision", "recall", "threshold"],
      [1, 1, 0.2],
      [1, 0.5, 0.3],
      [1, 0, ""],
    ]);
  });

  it("clips probabilities of exactly 0 and 1, and refuses ones outside 0..1 or labels other than 0/1", () => {
    assert.equal(one("=LOG.LOSS({0;1}, {0;1})"), 2.2204460492503136e-16);
    assert.ok(Math.abs(Number(one("=LOG.LOSS({0;1;1}, {0;1;0})")) - 12.014551129705717) < 1e-12);
    assert.equal(one("=LOG.LOSS({0;1}, {0.5;1.2})"), "#NUM!");
    assert.equal(one("=BRIER.SCORE({0;1}, {-0.1;0.5})"), "#NUM!");
    assert.equal(one("=LOG.LOSS({0;2}, {0.5;0.5})"), "#VALUE!");
    assert.equal(one('=BRIER.SCORE({"a";"b"}, {0.5;0.5})'), "#VALUE!");
    assert.equal(one('=AVERAGE.PRECISION({0;1}, {"x";0.5})'), "#VALUE!");
    assert.equal(one("=LOG.LOSS({TRUE;FALSE}, {0.3;0.4})"), one("=LOG.LOSS({1;0}, {0.3;0.4})"));
  });

  it("pairs the lists as the other model metrics do", () => {
    assert.equal(one("=LOG.LOSS({0;1;1}, {0.5;0.5})"), "#N/A");
    assert.equal(one("=COHEN.KAPPA({1;#N/A}, {1;2})"), "#N/A");
    assert.equal(one("=BRIER.SCORE(A1:A2, B1:B2)", [["", 0.5]]), "#CALC!");
    assert.equal(
      one("=AVERAGE.PRECISION(A1:A3, B1:B3)", [
        [1, 0.9],
        ["", 0.1],
        [0, 0.2],
      ]),
      1,
    );
  });
});

const SEED = Number(process.env["MODEL_METRICS_2_SEED"] ?? Date.now() % 1_000_000);
const GENERATED = 300;
const LONGEST = 30;
const SCORE_STEPS = 10;
const CLASS_POOLS: readonly Label[][] = [
  [0, 1],
  [1, 2, 3],
  ["bird", "cat", "dog", "fish"],
  [-2, 5],
];

const lengthOf = (random: Random): number => 1 + Math.floor(random() * LONGEST);
const valueOf = (read: number | { code: string }): number => (typeof read === "number" ? read : Number.NaN);
const close = (left: number, right: number): boolean => Math.abs(left - right) <= RELATIVE_TOLERANCE * Math.max(1, Math.abs(right));
const countsOf = (actual: readonly Label[], predicted: readonly Label[]): number[][] => {
  const counts = confusionMatrix(actual, predicted);
  if (isSpreadsheetErrorValue(counts)) throw new Error("no confusion matrix");
  return counts;
};

/** The area under the curve's points by the trapezoid rule. */
const trapezoidArea = (points: readonly CellValue[][]): number =>
  points.slice(2).reduce((area, [fpr = 0, tpr = 0], at) => {
    const [previousFpr = 0, previousTpr = 0] = points[at + 1] ?? [];
    return area + ((Number(fpr) - Number(previousFpr)) * (Number(tpr) + Number(previousTpr))) / 2;
  }, 0);

describe(`the second round of model metrics over generated inputs (seed ${SEED})`, () => {
  const random = seededRandom(SEED);
  const cases = Array.from({ length: GENERATED }, () => {
    const length = lengthOf(random);
    const pool = pick(random, CLASS_POOLS);
    const actual = Array.from({ length }, () => pick(random, pool));
    return {
      actual,
      predicted: actual.map((label) => (random() < 0.5 ? label : pick(random, pool))),
      binary: Array.from({ length }, () => (random() < 0.5 ? 0 : 1)),
      scores: Array.from({ length }, () => Math.floor(random() * SCORE_STEPS) / SCORE_STEPS),
    };
  });

  it("gives micro F1, precision and recall as the accuracy", () => {
    cases.forEach(({ actual, predicted }) =>
      (["precision", "recall", "f1"] as const).forEach((metric) =>
        assert.ok(close(averagedScore(countsOf(actual, predicted), metric, "micro"), valueOf(classificationScore(actual, predicted, "accuracy")))),
      ),
    );
  });

  it("gives the macro recall as balanced accuracy when every class occurs in actual", () => {
    cases.forEach(({ actual, predicted }) => {
      const counts = countsOf(actual, predicted);
      if (counts.some((row) => row.every((count) => count === 0))) return;
      assert.ok(close(averagedScore(counts, "recall", "macro"), balancedAccuracy(counts)));
    });
  });

  it("keeps MCC and kappa within −1 and 1, both 1 for a rater agreeing with itself", () => {
    cases.forEach(({ actual, predicted }) => {
      const counts = countsOf(actual, predicted);
      const mcc = matthews(counts);
      assert.ok(mcc >= -1 - RELATIVE_TOLERANCE && mcc <= 1 + RELATIVE_TOLERANCE);
      const self = cohenKappa(countsOf(actual, actual), "quadratic");
      assert.ok(isSpreadsheetErrorValue(self) ? new Set(actual).size === 1 : close(self, 1));
      if (new Set(actual).size > 1) assert.ok(close(matthews(countsOf(actual, actual)), 1));
    });
  });

  it("gives ROC.AUC as the trapezoid area under the ROC curve's points", () => {
    cases.forEach(({ binary, scores }) => {
      const curve = classificationCurve(binary, scores, "roc");
      const auc = rocAuc(binary, scores);
      if (isSpreadsheetErrorValue(curve) || isSpreadsheetErrorValue(auc)) return assert.ok(isSpreadsheetErrorValue(curve) && isSpreadsheetErrorValue(auc));
      assert.ok(close(trapezoidArea(curve), auc), JSON.stringify({ binary, scores }));
    });
  });

  it("keeps average precision, Brier and log loss in range, and perfect scores perfect", () => {
    cases.forEach(({ binary, scores }) => {
      const ap = averagePrecision(binary, scores);
      if (!isSpreadsheetErrorValue(ap)) assert.ok(ap >= 0 && ap <= 1 + RELATIVE_TOLERANCE);
      if (!isSpreadsheetErrorValue(ap)) assert.equal(averagePrecision(binary, binary), 1);
      const brier = brierScore(binary, scores);
      assert.ok(!isSpreadsheetErrorValue(brier) && brier >= 0 && brier <= 1);
      const loss = logLoss(binary, scores);
      assert.ok(isSpreadsheetErrorValue(loss) ? new Set(binary).size === 1 : loss >= 0);
    });
  });
});
