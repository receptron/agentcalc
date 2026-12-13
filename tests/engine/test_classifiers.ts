// LDA, QDA, NAIVEBAYES, KNN and KNN.REGRESS, which Excel and Google Sheets do not have. Checked against scikit-learn
// 1.10.0 (fixtures/classifiers-reference.json, from tests/tools/generate_classifiers_reference.py): labels exactly,
// probabilities, LDA's transform up to each direction's sign, and what scikit-learn raises. Then the argument rules both
// ways and generated properties, which print their seed; rerun one with CLASSIFIERS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import { firstLargest, softmax } from "../../src/engine/functions/class-scores-math.ts";
import { nearestNeighbours, neighbourMean, neighbourProbabilities } from "../../src/engine/functions/nearest-neighbours-math.ts";
import type { CellValue } from "../../src/engine/types.ts";

// The issue pins probabilities, the transform and KNN.REGRESS to this, relative to max(1, |value|).
const PINNED = 1e-10;
const SEED = Number(process.env["CLASSIFIERS_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 60;

type Label = number | string;

interface ReferenceCase {
  name?: string;
  function: string;
  x: number[][];
  y: Label[];
  new: number[][];
  k?: number;
  weights?: string;
  classes?: Label[];
  predict?: Label[];
  proba?: number[][];
  transform?: number[][];
  error?: string;
}

const isReferenceCase = (value: unknown): value is ReferenceCase =>
  isObject(value) && typeof Reflect.get(value, "function") === "string" && Array.isArray(Reflect.get(value, "x"));

const cases = referenceCases("classifiers-reference.json", isReferenceCase);
const literal = (value: Label): string => (typeof value === "string" ? `"${value}"` : String(value));
const arrayOf = (rows: readonly (readonly Label[])[]): string => `{${rows.map((row) => row.map(literal).join(",")).join(";")}}`;
const near = (actual: CellValue | undefined, expected: number): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= PINNED * Math.max(1, Math.abs(expected));

/** The case's formula with `output` as its last argument (none when empty). */
function formulaOf(each: ReferenceCase, output: string): string {
  const neighbours = each.k === undefined ? [] : [String(each.k), `"${each.weights ?? "uniform"}"`];
  const tail = output === "" ? [] : [`"${output}"`];
  return `=${each.function}(${[arrayOf(each.x), arrayOf(each.y.map((label) => [label])), arrayOf(each.new), ...neighbours, ...tail].join(",")})`;
}

const spill = (formula: string): CellValue[][] => spilledBeside(formula, [[""]]);

function checkProbabilities(each: ReferenceCase): void {
  const table = spill(formulaOf(each, "proba"));
  assert.deepEqual(table[0], each.classes);
  (each.proba ?? []).forEach((row, r) => row.forEach((value, c) => assert.ok(near(table[r + 1]?.[c], value), `point ${r} class ${c}`)));
}

/** LDA's projection, each column compared up to its sign (an SVD direction's sign is arbitrary). */
function checkTransform(each: ReferenceCase): void {
  const expected = each.transform ?? [];
  if ((expected[0] ?? []).length === 0) return assert.deepEqual(spill(formulaOf(each, "transform")), [["#NUM!"]]);
  const table = spill(formulaOf(each, "transform")).slice(1);
  (expected[0] ?? []).forEach((_, c) => {
    const sign = Math.sign(Number(table[0]?.[c])) === Math.sign(expected[0]?.[c] ?? 0) ? 1 : -1;
    expected.forEach((row, r) => assert.ok(near(sign * Number(table[r]?.[c]), row[c] ?? Number.NaN), `point ${r} direction ${c}`));
  });
}

function checkReference(each: ReferenceCase): void {
  const predicted = spill(formulaOf(each, "")).map((row) => row[0]);
  if (each.error !== undefined) return assert.deepEqual(predicted, ["#NUM!"]);
  if (each.function === "KNN.REGRESS") return (each.predict ?? []).forEach((value, r) => assert.ok(near(predicted[r], Number(value)), `point ${r}`));
  assert.deepEqual(predicted, each.predict);
  checkProbabilities(each);
  if (each.function === "LDA") checkTransform(each);
}

describe("against scikit-learn 1.10.0", () => {
  cases.forEach((each, at) => {
    it(each.name ?? `${each.function} generated case ${at}`, () => checkReference(each));
  });

  it("holds every function, both weights, text labels and each error scikit-learn raises", () => {
    ["LDA", "QDA", "NAIVEBAYES", "KNN", "KNN.REGRESS"].forEach((name) =>
      assert.ok(
        cases.some((each) => each.function === name && each.error === undefined),
        name,
      ),
    );
    ["uniform", "distance"].forEach((weights) => assert.ok(cases.some((each) => each.weights === weights)));
    ["LinAlgError", "ValueError", "nonfinite"].forEach((error) =>
      assert.ok(
        cases.some((each) => each.error === error),
        error,
      ),
    );
    assert.ok(cases.some((each) => typeof each.y[0] === "string" && each.error === undefined));
    assert.ok(
      cases.some((each) => each.transform?.[0]?.length === 1 && each.classes?.length === 3),
      "a rank-one LDA projection",
    );
    assert.ok(
      cases.some((each) => each.transform?.[0]?.length === 0),
      "an LDA with no direction",
    );
  });
});

const TRAINING: Label[][] = [
  [1, 2, "a"],
  [2, 1, "a"],
  [1.5, 1.8, "a"],
  [6, 5, "b"],
  [5, 6, "b"],
  [5.5, 5.2, "b"],
];

const answer = (formula: string, rows: Label[][] = TRAINING): CellValue[][] => spilledBeside(formula, rows);

describe("the arguments", () => {
  it("reads x and y as ranges, and predicts the training rows when new_x is left out", () => {
    assert.deepEqual(answer("=LDA(A1:B6,C1:C6)"), [["a"], ["a"], ["a"], ["b"], ["b"], ["b"]]);
    assert.deepEqual(answer("=KNN(A1:B6,C1:C6,,1)").flat(), ["a", "a", "a", "b", "b", "b"]);
  });

  it("spills a row when y is a row", () => {
    assert.deepEqual(answer("=NAIVEBAYES({1,2,6,7;1,1,5,5},{1,1,2,2},{1.5,6.5;1,5})", [[""]]), [[1, 2]]);
  });

  it("heads the probabilities with the sorted classes and the projection with LD1 …", () => {
    assert.deepEqual(answer('=QDA(A1:B6,C1:C6,{1,2},"proba")', [...TRAINING, [3, 3, "a"], [6, 6, "b"]])[0], ["a", "b"]);
    assert.deepEqual(answer('=LDA(A1:B6,C1:C6,{1,2},"transform")')[0], ["LD1"]);
  });

  it("answers #NUM! for a point whose probabilities overflow, and the other points as usual", () => {
    assert.deepEqual(
      answer('=QDA(A1:B8,C1:C8,{1E+308,1;1,2},"proba")', [...TRAINING, [3, 3, "a"], [6, 6, "b"]])
        .slice(1)
        .flat()
        .slice(0, 2),
      ["#NUM!", "#NUM!"],
    );
    assert.deepEqual(answer("=NAIVEBAYES(A1:B6,C1:C6,{1E+308,1;1,2})"), [["#NUM!"], ["a"]]);
  });

  it("answers the argument errors", () => {
    const expectations: [string, string][] = [
      ["=LDA(A1:B3,C1:C3)", "#DIV/0!"],
      ['=LDA(A1:B6,C1:C6,,"odds")', "#VALUE!"],
      ['=QDA(A1:B6,C1:C6,,"transform")', "#VALUE!"],
      ["=LDA(A1:B6,C1:C6,{1,2,3})", "#REF!"],
      ['=LDA({1,"x";2,3;4,5;6,7},{1;1;2;2})', "#VALUE!"],
      ["=KNN(A1:B6,C1:C6,{1,2},0)", "#NUM!"],
      ["=KNN(A1:B6,C1:C6,{1,2},1.5)", "#NUM!"],
      ["=KNN(A1:B6,C1:C6,{1,2},7)", "#NUM!"],
      ['=KNN(A1:B6,C1:C6,{1,2},1,"nearest")', "#VALUE!"],
      ["=KNN.REGRESS(A1:B6,C1:C6,{1,2},1)", "#VALUE!"],
      ["=KNN(A1:B6,C1:C6,{1,2},NA())", "#N/A"],
      ["=NAIVEBAYES(A1:B6,C1:C6,{1E+308,1})", "#NUM!"],
      ['=KNN(A1:B6,C1:C6,{1E+308,1},2,"distance")', "#NUM!"],
    ];
    expectations.forEach(([formula, error]) => assert.deepEqual(answer(formula), [[error]], formula));
  });
});

/** A random training set: `classes` labels over 1 to 3 features, each class a few rows around its own centre. */
function trainingSet(random: Random): { x: number[][]; y: number[] } {
  const features = 1 + Math.floor(random() * 3);
  const classes = 2 + Math.floor(random() * 3);
  const rows = Array.from({ length: classes * (features + 3) }, (_, at) => at % classes);
  const x = rows.map((label) => Array.from({ length: features }, () => label * 3 + random() * 4));
  return { x, y: rows.map((label) => (label + 1) * 10) };
}

describe(`generated data (seed ${SEED}; rerun with CLASSIFIERS_SEED=${SEED})`, () => {
  it("answers probabilities in [0, 1] that sum to 1, the label being the first largest", () => {
    forTrials(SEED, TRIALS, (random) => {
      const { x, y } = trainingSet(random);
      const name = pick(random, ["LDA", "QDA", "NAIVEBAYES", "KNN"]);
      const extra = name === "KNN" ? `,${1 + Math.floor(random() * x.length)},"${pick(random, ["uniform", "distance"])}"` : "";
      const head = `=${name}(${arrayOf(x)},${arrayOf(y.map((label) => [label]))},${arrayOf(x)}${extra}`;
      const table = spill(`${head},"proba")`);
      const labels = spill(`${head})`).map((row) => row[0]);
      table.slice(1).forEach((row, r) => {
        const values = row.map(Number);
        assert.ok(Math.abs(values.reduce((total, value) => total + value, 0) - 1) < PINNED && values.every((value) => value >= 0 && value <= 1), head);
        assert.equal(labels[r], table[0]?.[firstLargest(values)], head);
      });
    });
  });

  it("with k the training rows and uniform weights, answers the class shares and the mean everywhere", () => {
    forTrials(SEED + 1, TRIALS, (random) => {
      const { x, y } = trainingSet(random);
      const point = x[Math.floor(random() * x.length)] ?? [];
      const neighbours = nearestNeighbours(x, point, x.length, "uniform");
      const codes = y.map((label) => label / 10 - 1);
      const classes = Math.max(...codes) + 1;
      const shares = Array.from({ length: classes }, (_, k) => codes.filter((code) => code === k).length / codes.length);
      neighbourProbabilities(neighbours, codes, classes).forEach((value, k) => assert.ok(Math.abs(value - (shares[k] ?? 0)) < PINNED));
      assert.ok(Math.abs(neighbourMean(neighbours, y) - y.reduce((total, value) => total + value, 0) / y.length) < PINNED * 100);
    });
  });
});

describe("the pure rules", () => {
  it("softmax shifts by the largest score, so large scores neither overflow nor lose the order", () => {
    assert.deepEqual(softmax([1000, 1000]), [0.5, 0.5]);
    assert.deepEqual(softmax([-Infinity, 0]), [0, 1]);
    assert.equal(firstLargest([0.2, 0.4, 0.4]), 1);
  });

  it("takes neighbours at equal distances in training order", () => {
    assert.deepEqual(
      nearestNeighbours([[1], [-1], [1]], [0], 2, "uniform").map(({ index }) => index),
      [0, 1],
    );
  });
});
