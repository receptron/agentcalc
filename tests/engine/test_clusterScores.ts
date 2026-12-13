// CLUSTER.SCORE and CLUSTER.AGREEMENT, which Excel and Google Sheets do not have. Checked against
// scikit-learn (fixtures/cluster-scores-reference.json, from tests/tools/generate_cluster_scores_reference.py)
// to the issue's tolerance, then the argument rules both ways, the pure rules, and generated properties,
// which print their seed; rerun them with CLUSTER_SCORES_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { assertRelativelyClose } from "./closeness.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import { adjustedRand, agreementScore, AGREEMENT_METRICS, contingencyOf, entropyOf } from "../../src/engine/functions/cluster-agreement-math.ts";
import { calinskiHarabasz, clusterCountFailure, daviesBouldin, silhouetteSamples } from "../../src/engine/functions/cluster-internal-scores-math.ts";
import { labelledRows } from "../../src/engine/functions/cluster-score-table-math.ts";
import { distanceOf, EUCLIDEAN } from "../../src/engine/functions/distance-metrics-math.ts";
import { labelClasses } from "../../src/engine/functions/label-classes-math.ts";
import { CALC_ERROR, DIV_ZERO_ERROR, isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, REF_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";

// The issue pins every reference value to this.
const TOLERANCE = 1e-12;
const COLUMNS = "ABCDEFG";

type Label = number | string;

interface ScoreCase {
  kind: "score";
  rows: number[][];
  labels: Label[];
  score: string;
  distance: string | null;
  expected: number | number[] | string;
}

interface AgreementCase {
  kind: "agreement";
  truth: Label[];
  predicted: Label[];
  metric: string;
  average: string | null;
  expected: number;
}

const isCase = (value: unknown): value is ScoreCase | AgreementCase =>
  isObject(value) && (Reflect.get(value, "kind") === "score" || Reflect.get(value, "kind") === "agreement");
const cases = referenceCases("cluster-scores-reference.json", isCase);
const scoreCases = cases.filter((value): value is ScoreCase => value.kind === "score");
const agreementCases = cases.filter((value): value is AgreementCase => value.kind === "agreement");

const column = (at: number): string => COLUMNS[at] ?? "Z";
const quoted = (word: string | null): string => (word === null ? "" : `"${word}"`);
const optional = (words: (string | null)[]): string => words.map((word) => `,${quoted(word)}`).join("");

/** CLUSTER.SCORE's answer with the rows in the first columns and the labels in the next. */
function scoreOf(rows: readonly (readonly StoredCellValue[])[], labels: readonly StoredCellValue[], options: string): CellValue[][] {
  const width = rows[0]?.length ?? 1;
  const last = rows.length;
  const formula = `=CLUSTER.SCORE(A1:${column(width - 1)}${last},${column(width)}1:${column(width)}${last}${options})`;
  return spilledBeside(
    formula,
    rows.map((row, index) => [...row, labels[index] ?? ""]),
  );
}

/** CLUSTER.AGREEMENT's answer with the two labellings in columns A and B. */
function agreementOf(truth: readonly StoredCellValue[], predicted: readonly StoredCellValue[], options: string): CellValue {
  const last = Math.max(truth.length, predicted.length);
  const rows = Array.from({ length: last }, (_, index) => [truth[index] ?? "", predicted[index] ?? ""]);
  return spilledBeside(`=CLUSTER.AGREEMENT(A1:A${truth.length},B1:B${predicted.length}${options})`, rows)[0]?.[0] ?? "";
}

const expectNumber = (actual: CellValue | undefined, expected: number, label: string): void => assertRelativelyClose(actual, expected, label, TOLERANCE);

describe("against scikit-learn", () => {
  it("answers every internal score of the fixture", () => {
    scoreCases.forEach(({ rows, labels, score, distance, expected }, index) => {
      const answer = scoreOf(rows, labels, optional(distance === null ? [score] : [score, distance]));
      const label = `case ${index} ${score} ${distance ?? ""}`;
      if (typeof expected === "string") assert.deepEqual(answer, [[expected]], label);
      else if (typeof expected === "number") expectNumber(answer[0]?.[0], expected, label);
      else expected.forEach((value, row) => expectNumber(answer[row]?.[0], value, `${label} row ${row}`));
    });
  });

  it("answers every agreement score of the fixture", () => {
    agreementCases.forEach(({ truth, predicted, metric, average, expected }, index) =>
      expectNumber(agreementOf(truth, predicted, optional(average === null ? [metric] : [metric, average])), expected, `case ${index} ${metric}`),
    );
  });

  it("covers every score, distance, agreement metric and average, text and noise labels, and the refusals", () => {
    ["silhouette", "silhouette_samples", "calinski_harabasz", "davies_bouldin"].forEach((score) =>
      assert.ok(
        scoreCases.some((c) => c.score === score),
        score,
      ),
    );
    ["sqeuclidean", "cityblock", "chebyshev", "cosine", "correlation", "minkowski:3", "mahalanobis"].forEach((name) =>
      assert.ok(
        scoreCases.some((c) => c.distance === name),
        name,
      ),
    );
    AGREEMENT_METRICS.forEach((metric) =>
      assert.ok(
        agreementCases.some((c) => c.metric === metric),
        metric,
      ),
    );
    ["geometric", "min", "max"].forEach((average) =>
      assert.ok(
        agreementCases.some((c) => c.average === average),
        average,
      ),
    );
    assert.ok(scoreCases.some((c) => c.labels.includes(-1)));
    assert.ok(scoreCases.some((c) => c.labels.some((label) => typeof label === "string")));
    assert.ok(scoreCases.some((c) => c.expected === "#DIV/0!"));
  });
});

const ISSUE_ROWS = [
  [1, 2],
  [1.5, 1.8],
  [5, 8],
  [8, 8],
  [1, 0.6],
  [9, 11],
];
const ISSUE_LABELS = [0, 0, 1, 1, 0, 1];
const only = (error: { code: string }): CellValue[][] => [[error.code]];

describe("CLUSTER.SCORE's arguments", () => {
  it("defaults to the silhouette, Euclidean, and takes the metric and distance in any case", () => {
    assert.deepEqual(scoreOf(ISSUE_ROWS, ISSUE_LABELS, ""), scoreOf(ISSUE_ROWS, ISSUE_LABELS, ',"Silhouette","EUCLIDEAN"'));
    assert.deepEqual(scoreOf(ISSUE_ROWS, ISSUE_LABELS, ',"silhouette",'), scoreOf(ISSUE_ROWS, ISSUE_LABELS, ""));
  });

  it("scores KMEANS's labels written straight in, as the issue's example does", () => {
    const data = ISSUE_ROWS.map((row) => [...row, ""]);
    const nested = spilledBeside("=CLUSTER.SCORE(A1:B6,KMEANS(A1:B6,2))", data);
    assert.deepEqual(nested, scoreOf(ISSUE_ROWS, ISSUE_LABELS, ""));
  });

  it("is #VALUE! for another score word, distance, or a distance other than Euclidean for the two Euclidean scores", () => {
    [',"inertia"', ',"silhouette","manhattan"', ",1", ',"calinski_harabasz","cityblock"', ',"davies_bouldin","minkowski:2"'].forEach((options) =>
      assert.deepEqual(scoreOf(ISSUE_ROWS, ISSUE_LABELS, options), only(VALUE_ERROR), options),
    );
    assert.equal(typeof scoreOf(ISSUE_ROWS, ISSUE_LABELS, ',"davies_bouldin","euclidean"')[0]?.[0], "number");
    assert.deepEqual(scoreOf(ISSUE_ROWS, [1, 1, 1, 1, 1, 1], ',"calinski_harabasz","cityblock"'), only(VALUE_ERROR));
  });

  it("is #N/A for labels of another length, and #DIV/0! for one cluster or a cluster per row", () => {
    assert.deepEqual(
      spilledBeside(
        "=CLUSTER.SCORE(A1:B6,C1:C5)",
        ISSUE_ROWS.map((row, index) => [...row, ISSUE_LABELS[index] ?? 0]),
      ),
      only(NA_ERROR),
    );
    assert.deepEqual(scoreOf(ISSUE_ROWS, [3, 3, 3, 3, 3, 3], ""), only(DIV_ZERO_ERROR));
    assert.deepEqual(scoreOf(ISSUE_ROWS, [0, 1, 2, 3, 4, 5], ',"calinski_harabasz"'), only(DIV_ZERO_ERROR));
  });
});

describe("CLUSTER.SCORE's arguments", () => {
  it("passes an error cell through, data first, and is #CALC! with no usable row", () => {
    assert.deepEqual(
      scoreOf(
        [
          [1, 2],
          ["=1/0", 1],
          [3, 3],
        ],
        ["=NA()", 1, 0],
        "",
      ),
      only(DIV_ZERO_ERROR),
    );
    assert.deepEqual(
      scoreOf(
        [
          [1, 2],
          [2, 1],
          [3, 3],
        ],
        ["=NA()", 1, 0],
        "",
      ),
      only(NA_ERROR),
    );
    assert.deepEqual(scoreOf(ISSUE_ROWS, ["", "", "", "", "", ""], ""), only(CALC_ERROR));
  });

  it("leaves out a row with a blank or text, or a blank label, and answers it blank in the samples column", () => {
    const table: StoredCellValue[][] = [
      [1, 2, 0],
      [1.5, 1.8, 0],
      [4, "x", 1],
      [5, 8, 1],
      [8, 8, 1],
      [1, 0.6, 0],
      [9, 11, 1],
      [20, 20, ""],
    ];
    const answer = spilledBeside('=CLUSTER.SCORE(A1:B8,C1:C8,"silhouette_samples")', table);
    assert.deepEqual(answer, scoreOf(ISSUE_ROWS, ISSUE_LABELS, ',"silhouette_samples"'));
    const paired = labelledRows(
      table.map((row) => row.slice(0, 2)),
      table.map((row) => row[2] ?? ""),
    );
    assert.deepEqual(isSpreadsheetErrorValue(paired) ? paired : paired.placed.kept, [0, 1, 3, 4, 5, 6]);
  });
});

describe("CLUSTER.SCORE's arguments", () => {
  it("reads text labels without regard to case, and TRUE/FALSE as 1/0", () => {
    const text = ISSUE_LABELS.map((label, index) => (label === 0 ? (index % 2 === 0 ? "a" : "A") : "b"));
    assert.deepEqual(scoreOf(ISSUE_ROWS, text, ""), scoreOf(ISSUE_ROWS, ISSUE_LABELS, ""));
    const logical = ISSUE_LABELS.map((label) => label === 1);
    assert.deepEqual(scoreOf(ISSUE_ROWS, logical, ""), scoreOf(ISSUE_ROWS, ISSUE_LABELS, ""));
  });

  it("is #DIV/0! for a cosine silhouette with a row of zeros, and #NUM! past the pair cap", () => {
    const zero = [[0, 0], ...ISSUE_ROWS.slice(1)];
    assert.deepEqual(scoreOf(zero, ISSUE_LABELS, ',"silhouette","cosine"'), only(DIV_ZERO_ERROR));
    assert.equal(typeof scoreOf(zero, ISSUE_LABELS, ',"davies_bouldin"')[0]?.[0], "number");
    const many = Array.from({ length: 1025 }, (_, index) => [index % 7, index % 11]);
    assert.deepEqual(
      scoreOf(
        many,
        many.map((_, index) => index % 2),
        "",
      ),
      only(NUM_ERROR),
    );
    assert.equal(
      typeof scoreOf(
        many,
        many.map((_, index) => index % 2),
        ',"calinski_harabasz"',
      )[0]?.[0],
      "number",
    );
  });

  it("answers the exact silhouette where every distance is 0 or 2, and #DIV/0! where a correlation distance is not a number", () => {
    const line = [[1], [2], [-1], [-3]];
    assert.deepEqual(scoreOf(line, [0, 0, 1, 1], ',"silhouette_samples","cosine"'), [[1], [1], [1], [1]]);
    assert.deepEqual(scoreOf(line, [0, 1, 0, 1], ',"silhouette","cosine"'), [[-0.5]]);
    assert.deepEqual(scoreOf(line, [0, 0, 1, 1], ',"silhouette","correlation"'), only(DIV_ZERO_ERROR));
    const pairs = [
      [1, 2],
      [0, 3],
      [2, 1],
      [5, 0],
    ];
    assert.deepEqual(scoreOf(pairs, [0, 0, 1, 1], ',"silhouette","correlation"'), [[1]]);
  });
});

describe("CLUSTER.SCORE's arguments", () => {
  it("weighs one column's Mahalanobis silhouette as the Euclidean one, the scale cancelling", () => {
    const line = [[1], [2.5], [4], [9], [10], [12.5]];
    expectNumber(
      scoreOf(line, [0, 0, 0, 1, 1, 1], ',"silhouette","mahalanobis"')[0]?.[0],
      Number(scoreOf(line, [0, 0, 0, 1, 1, 1], "")[0]?.[0]),
      "mahalanobis",
    );
  });

  it("is #NUM! when an answer passes the largest number", () => {
    const huge = [
      [0, 0],
      [1, 0],
      [1e200, 1e200],
      [1e200, 1e200],
    ];
    assert.deepEqual(scoreOf(huge, [0, 0, 1, 1], ',"calinski_harabasz"'), only(NUM_ERROR));
  });
});

describe("CLUSTER.AGREEMENT's arguments", () => {
  const truth = [0, 0, 1, 1, 2, 2];
  const predicted = [1, 1, 0, 0, 0, 2];

  it("defaults to the adjusted Rand index, and NMI to the arithmetic mean", () => {
    assert.equal(agreementOf(truth, predicted, ""), agreementOf(truth, predicted, ',"ARI"'));
    assert.equal(agreementOf(truth, predicted, ',"nmi"'), agreementOf(truth, predicted, ',"nmi","Arithmetic"'));
    assert.equal(agreementOf(truth, predicted, ',"nmi"'), agreementOf(truth, predicted, ',"v_measure"'));
  });

  it("is #VALUE! for another metric or average, or a label that is not a number, text or logical", () => {
    [',"rand"', ',"nmi","mean"', ",2"].forEach((options) => assert.equal(agreementOf(truth, predicted, options), VALUE_ERROR.code, options));
  });

  it("is #N/A for lists of different lengths, leaves out a pair with a blank, and is #CALC! with none", () => {
    assert.equal(agreementOf(truth, predicted.slice(0, 5), ""), NA_ERROR.code);
    assert.equal(agreementOf([...truth, 5], [...predicted, ""], ""), agreementOf(truth, predicted, ""));
    assert.equal(agreementOf(["", ""], [1, 2], ""), CALC_ERROR.code);
  });

  it("passes an error cell through, and reads text without regard to case", () => {
    assert.equal(agreementOf(["=NA()", 1], [1, 2], ""), NA_ERROR.code);
    assert.equal(agreementOf(["a", "A", "b", "B"], ["x", "x", "y", "y"], ""), 1);
  });
});

describe("the pure rules", () => {
  it("numbers classes in the order they first appear, text alike in any case", () => {
    assert.deepEqual(labelClasses(["b", "a", "B", 2, "2"]), { classes: [0, 1, 0, 2, 3], sizes: [2, 1, 1, 1] });
    assert.deepEqual(labelClasses([]), { classes: [], sizes: [] });
  });

  it("refuses fewer than two clusters or as many clusters as rows", () => {
    const rows = [[0], [1], [2]];
    assert.equal(clusterCountFailure({ rows, labels: labelClasses([0, 0, 0]) }), DIV_ZERO_ERROR);
    assert.equal(clusterCountFailure({ rows, labels: labelClasses([0, 1, 2]) }), DIV_ZERO_ERROR);
    assert.equal(clusterCountFailure({ rows, labels: labelClasses([0, 1, 1]) }), undefined);
  });

  it("gives a singleton cluster and a row with a = b = 0 a silhouette of 0", () => {
    const samples = silhouetteSamples({ rows: [[0], [0], [5], [5], [9]], labels: labelClasses([0, 0, 1, 1, 2]) }, distanceOf(EUCLIDEAN));
    assert.deepEqual(samples, [1, 1, 1, 1, 0]);
    const tied = silhouetteSamples({ rows: [[1], [1], [1]], labels: labelClasses([0, 0, 1]) }, distanceOf(EUCLIDEAN));
    assert.deepEqual(tied, [0, 0, 0]);
  });

  it("answers Calinski-Harabasz 1 and Davies-Bouldin 0 when every cluster is a point", () => {
    const labelled = { rows: [[1], [1], [4], [4]], labels: labelClasses([0, 0, 1, 1]) };
    assert.equal(calinskiHarabasz(labelled), 1);
    assert.equal(daviesBouldin(labelled), 0);
  });

  it("answers the special cases of the agreement scores as scikit-learn does", () => {
    const one = labelClasses([0, 0, 0]);
    const split = labelClasses([0, 1, 2]);
    assert.equal(adjustedRand(contingencyOf(one, one)), 1);
    assert.equal(agreementScore(one, one, "nmi", "arithmetic"), 1);
    assert.equal(agreementScore(one, split, "nmi", "min"), 0);
    assert.equal(agreementScore(one, split, "homogeneity", "arithmetic"), 1);
    assert.equal(agreementScore(one, split, "completeness", "arithmetic"), 0);
    assert.equal(entropyOf([5]), 0);
    assert.equal(entropyOf([]), 0);
  });

  it("pairs data rows with labels: errors first, #N/A for another length, #CALC! for none", () => {
    assert.equal(labelledRows([[1], [2]], [0]), NA_ERROR);
    assert.equal(labelledRows([[1], [REF_ERROR]], [0, 1]), REF_ERROR);
    assert.equal(labelledRows([[1], [2]], [NA_ERROR, 1]), NA_ERROR);
    assert.equal(labelledRows([["x"], [2]], [0, ""]), CALC_ERROR);
  });
});

const SEED = Number(process.env["CLUSTER_SCORES_SEED"] ?? Date.now() % 1_000_000);
console.log(`CLUSTER_SCORES_SEED=${SEED}`);
const TRIALS = 40;
const SYMMETRIC = ["ari", "nmi", "mi", "v_measure"] as const;

const labelling = (random: Random, n: number, k: number): number[] => Array.from({ length: n }, (_, index) => (index < k ? index : Math.floor(random() * k)));
const permuted = (labels: readonly number[], k: number, shift: number): number[] => labels.map((label) => (label + shift) % k);

describe(`generated properties (CLUSTER_SCORES_SEED=${SEED})`, () => {
  it("the agreement scores are symmetric where scikit-learn's are, unchanged by renaming, and 1 for a labelling against itself", () => {
    forTrials(SEED, TRIALS, (random) => {
      const n = 3 + Math.floor(random() * 30);
      const k = 2 + Math.floor(random() * 3);
      const truth = labelClasses(labelling(random, n, k));
      const predictedLabels = labelling(random, n, pick(random, [2, 3, 4]));
      const predicted = labelClasses(predictedLabels);
      const renamed = labelClasses(permuted(predictedLabels, 5, 1).map((label) => `c${label}`));
      SYMMETRIC.forEach((metric) => {
        const forward = agreementScore(truth, predicted, metric, "arithmetic");
        assert.ok(Math.abs(forward - agreementScore(predicted, truth, metric, "arithmetic")) <= TOLERANCE, `${metric} symmetric`);
      });
      AGREEMENT_METRICS.forEach((metric) =>
        assert.ok(Math.abs(agreementScore(truth, predicted, metric, "geometric") - agreementScore(truth, renamed, metric, "geometric")) <= TOLERANCE, metric),
      );
      assert.equal(agreementScore(truth, truth, "ari", "arithmetic"), 1);
      assert.ok(Math.abs(agreementScore(truth, truth, "v_measure", "arithmetic") - 1) <= TOLERANCE);
    });
  });

  it("silhouettes lie in [−1, 1], the mean is CLUSTER.SCORE's answer, and every score is unchanged by renaming the clusters", () => {
    forTrials(SEED + 1, TRIALS, (random) => {
      const n = 4 + Math.floor(random() * 20);
      const k = 2 + Math.floor(random() * Math.min(3, n - 2));
      const rows = Array.from({ length: n }, () => [Math.round(random() * 100) / 10, Math.round(random() * 100) / 10]);
      const labels = labelling(random, n, k);
      const samples = silhouetteSamples({ rows, labels: labelClasses(labels) }, distanceOf(EUCLIDEAN));
      assert.ok(Array.isArray(samples) && samples.every((value) => value >= -1 && value <= 1));
      const mean = samples.reduce((sum, value) => sum + value, 0) / samples.length;
      expectNumber(scoreOf(rows, labels, "")[0]?.[0], mean, "mean");
      const renamed = labels.map((label) => `k${(label + 2) % k}`);
      ["", ',"calinski_harabasz"', ',"davies_bouldin"'].forEach((options) =>
        expectNumber(scoreOf(rows, renamed, options)[0]?.[0], Number(scoreOf(rows, labels, options)[0]?.[0]), options),
      );
    });
  });
});
