// SVM and SVM.PREDICT against scikit-learn 1.10's SVC / SVR (fixtures/svm-reference.json, from
// tests/tools/generate_svm_reference.py): gamma, the support vectors, dual coefficients, intercepts, counts, iterations,
// predictions and decisions through the formulas; then the formulas' arguments, refusals and bounds.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { referenceCases } from "./referenceFixture.ts";
import { field, isMatrix, isNumbers } from "./fixtureGuards.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { gammaOf, trainingKernel } from "../../src/engine/functions/svm-kernel-math.ts";
import { solveSmo } from "../../src/engine/functions/svm-solver-math.ts";
import { isWithinBounds, MAX_ROWS, MAX_WORK, predictionWork, svmPrediction, trainedSvm } from "../../src/engine/functions/svm-table-math.ts";
import { isSpreadsheetErrorValue, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";

interface SvmCase {
  name: string;
  task: string;
  kernel: string;
  C: number;
  gamma: string | number;
  x: number[][];
  y: number[];
  new_x: number[][];
  gamma_value: number;
  support: number[];
  dual_coef: number[][];
  intercept: number[];
  n_support: number[];
  n_iter: number[];
  predict: number[];
  decision?: number[] | number[][];
}

const isSvmCase = (value: unknown): value is SvmCase =>
  typeof value === "object" &&
  value !== null &&
  ["name", "task", "kernel"].every((key) => typeof field(value, key) === "string") &&
  ["C", "gamma_value"].every((key) => typeof field(value, key) === "number") &&
  ["string", "number"].includes(typeof field(value, "gamma")) &&
  ["x", "new_x", "dual_coef"].every((key) => isMatrix(field(value, key))) &&
  ["y", "support", "intercept", "n_support", "n_iter", "predict"].every((key) => isNumbers(field(value, key))) &&
  (field(value, "decision") === undefined || isNumbers(field(value, "decision")) || isMatrix(field(value, "decision")));

const CASES = referenceCases("svm-reference.json", isSvmCase);
const EDGES = ((): SvmCase[] => {
  const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/svm-reference.json", import.meta.url), "utf8"));
  const listed: unknown = typeof parsed === "object" && parsed !== null ? Reflect.get(parsed, "edges") : undefined;
  assert.ok(Array.isArray(listed) && listed.length > 0 && listed.every(isSvmCase), "svm-reference.json holds edges");
  return listed.filter(isSvmCase);
})();

// Rounding apart, relative to a value's size past 1, then absolute below it.
const TOLERANCE = 1e-9;
const close = (actual: number, expected: number): boolean => Math.abs(actual - expected) <= TOLERANCE * Math.max(1, Math.abs(expected));
const assertClose = (actual: readonly number[], expected: readonly number[], what: string): void => {
  assert.equal(actual.length, expected.length, `${what}: length`);
  actual.forEach((value, i) => assert.ok(close(value, expected[i] ?? NaN), `${what}[${i}]: ${value} vs ${expected[i]}`));
};

const letter = (index: number): string => String.fromCharCode("A".charCodeAt(0) + index);
const TEXT_CLASSES = ["ant", "bee", "cat"];

/** A case laid out as a sheet: x, then y (as text classes when `asText`), then new_x; and the three ranges. */
function sheetOf(c: SvmCase, asText: boolean): { rows: StoredCellValue[][]; ranges: string[] } {
  const width = c.x[0]?.length ?? 0;
  const label = (code: number): StoredCellValue => (asText ? (TEXT_CLASSES[code] ?? "") : code);
  const rows = Array.from({ length: Math.max(c.x.length, c.new_x.length) }, (_, r): StoredCellValue[] => [
    ...(c.x[r] ?? Array.from({ length: width }, () => "")),
    r < c.y.length ? label(c.y[r] ?? 0) : "",
    ...(c.new_x[r] ?? Array.from({ length: width }, () => "")),
  ]);
  const ranges = [
    `A1:${letter(width - 1)}${c.x.length}`,
    `${letter(width)}1:${letter(width)}${c.y.length}`,
    `${letter(width + 1)}1:${letter(2 * width)}${c.new_x.length}`,
  ];
  return { rows, ranges };
}

/** The settings arguments a case passes: kernel, C and gamma. */
const settingsOf = (c: SvmCase): string => `"${c.kernel}",${c.C},${typeof c.gamma === "string" ? `"${c.gamma}"` : c.gamma}`;
const taskOf = (c: SvmCase): string => (c.task === "regression" ? ',"regression"' : "");
const numbers = (cells: CellValue[][]): number[][] => cells.map((row) => row.map(Number));

/** What SVM spills for `part` on the case's sheet. */
function partOf(c: SvmCase, part: string): CellValue[][] {
  const { rows, ranges } = sheetOf(c, false);
  return spilledBeside(`=SVM(${ranges[0]},${ranges[1]},${settingsOf(c)},"${part}"${taskOf(c)})`, rows);
}

/** Every part of a fit, against scikit-learn's attributes. */
function expectFit(c: SvmCase): void {
  assert.equal(gammaOf(typeof c.gamma === "number" ? c.gamma : c.gamma === "auto" ? "auto" : "scale", c.x), c.gamma_value, "gamma");
  assert.deepEqual(partOf(c, "support"), c.support.length === 0 ? [["#CALC!"]] : c.support.map((row) => [row]), "support");
  assert.deepEqual(
    partOf(c, "n_support"),
    c.n_support.map((count) => [count]),
    "n_support",
  );
  assert.deepEqual(
    partOf(c, "n_iter"),
    c.n_iter.map((count) => [count]),
    "n_iter",
  );
  assertClose(numbers(partOf(c, "intercept")).flat(), c.intercept, "intercept");
  if (c.support.length === 0) return assert.deepEqual(partOf(c, "dual_coef"), [["#CALC!"]]);
  const dual = numbers(partOf(c, "dual_coef"));
  assert.equal(dual.length, c.dual_coef.length, "dual_coef rows");
  dual.forEach((row, r) => assertClose(row, c.dual_coef[r] ?? [], `dual_coef row ${r}`));
  assert.deepEqual(
    numbers(partOf(c, "support_vectors")),
    c.support.map((row) => c.x[row] ?? []),
    "support_vectors",
  );
}

/** SVM.PREDICT's predictions and decisions on the case's new points, against scikit-learn's. */
function expectPredictions(c: SvmCase): void {
  const { rows, ranges } = sheetOf(c, false);
  const call = (output: string): CellValue[][] => spilledBeside(`=SVM.PREDICT(${ranges.join(",")},${settingsOf(c)},"${output}"${taskOf(c)})`, rows);
  if (c.task === "regression") return assertClose(numbers(call("predict")).flat(), c.predict, "predict");
  assert.deepEqual(
    call("predict"),
    c.predict.map((value) => [value]),
    "predict",
  );
  const decision = c.decision ?? [];
  if (isNumbers(decision)) return assertClose(numbers(call("decision")).flat(), decision, "decision");
  const [header, ...scores] = call("decision");
  assert.deepEqual(
    header,
    Array.from({ length: decision[0]?.length ?? 0 }, (_, k) => k),
    "decision classes",
  );
  assert.equal(scores.length, decision.length, "decision rows");
  numbers(scores).forEach((row, i) => assertClose(row, decision[i] ?? [], `decision row ${i}`));
}

describe("SVM against scikit-learn's SVC and SVR", () => {
  it("covers every kernel, both tasks, two and three classes, and the named edges", () => {
    ["rbf", "linear", "poly"].forEach((kernel) =>
      assert.ok(
        CASES.some((c) => c.kernel === kernel && c.task === "regression") && CASES.some((c) => c.kernel === kernel && c.n_support.length === 3),
        kernel,
      ),
    );
    assert.ok(EDGES.some((c) => c.support.length === 0) && EDGES.some((c) => c.dual_coef.flat().every((value) => Math.abs(value) === c.C)));
    assert.ok(
      EDGES.some((c) => (c.n_iter[0] ?? 0) > 100),
      "a fit long enough to shrink and unshrink",
    );
  });

  [...CASES, ...EDGES].forEach((c) => {
    it(`${c.name}: the fit's parts`, () => expectFit(c));
    it(`${c.name}: predictions and decisions`, () => expectPredictions(c));
  });
});

const TRAINING: StoredCellValue[][] = [
  [0, 0, "no", 0.2, 0.1],
  [1, 0, "yes", 1.1, 0.4],
  [0, 1, "yes", "", ""],
  [1, 1, "no", "", ""],
  [2, 1, "yes", "", ""],
  [2, 0, "no", "", ""],
];
const answer = (formula: string, rows: StoredCellValue[][] = TRAINING): CellValue[][] => spilledBeside(formula, rows);

describe("SVM's arguments and refusals", () => {
  it("names text classes and spills a prediction per point, a row of them when y is a row", () => {
    const [threeClasses] = CASES.filter((c) => c.n_support.length === 3);
    assert.ok(threeClasses);
    const { rows, ranges } = sheetOf(threeClasses, true);
    const call = `=SVM.PREDICT(${ranges.join(",")},${settingsOf(threeClasses)})`;
    assert.deepEqual(
      spilledBeside(call, rows),
      threeClasses.predict.map((code) => [TEXT_CLASSES[code] ?? ""]),
    );
    assert.deepEqual(answer("=SVM.PREDICT(A1:B6,C1:C6,D1:E2)").length, 2);
    assert.deepEqual(answer("=SVM.PREDICT(A1:B6,C1:C6)").length, 6);
  });

  it("reads gamma as a word in any case or a number from 0, and refuses others", () => {
    assert.deepEqual(answer('=SVM(A1:B6,C1:C6,,,"SCALE","intercept")'), answer('=SVM(A1:B6,C1:C6,,,,"intercept")'));
    assert.deepEqual(answer('=SVM(A1:B6,C1:C6,,,0,"n_iter")').length, 1);
    assert.deepEqual(answer("=SVM(A1:B6,C1:C6,,,-1)"), [["#NUM!"]]);
    assert.deepEqual(answer('=SVM(A1:B6,C1:C6,,,"wide")'), [["#VALUE!"]]);
    assert.deepEqual(answer("=SVM(A1:B6,C1:C6,,,TRUE)"), [["#VALUE!"]]);
  });

  it("refuses C at or below 0 with #NUM!, an unknown kernel, part, output or task with #VALUE!", () => {
    ["0", "-1"].forEach((cost) => assert.deepEqual(answer(`=SVM(A1:B6,C1:C6,,${cost})`), [["#NUM!"]], cost));
    assert.deepEqual(answer('=SVM(A1:B6,C1:C6,"sigmoid")'), [["#VALUE!"]]);
    assert.deepEqual(answer('=SVM(A1:B6,C1:C6,,,,"coef")'), [["#VALUE!"]]);
    assert.deepEqual(answer('=SVM.PREDICT(A1:B6,C1:C6,,,,,"proba")'), [["#VALUE!"]]);
    assert.deepEqual(answer('=SVM(A1:B6,C1:C6,,,,,"ranking")'), [["#VALUE!"]]);
  });

  it("refuses one class with #NUM!, text targets for regression and decisions for regression with #VALUE!", () => {
    assert.deepEqual(answer('=SVM(A1:B2,{"no";"no"})'), [["#NUM!"]]);
    assert.deepEqual(answer('=SVM(A1:B6,C1:C6,,,,,"regression")'), [["#VALUE!"]]);
    assert.deepEqual(answer('=SVM.PREDICT(A1:B6,A1:A6,,,,,"decision","regression")'), [["#VALUE!"]]);
  });

  it("passes on an error in the data and reads the settings in argument order", () => {
    const failing = TRAINING.map((row, r) => (r === 2 ? [row[0] ?? "", "=1/0", ...row.slice(2)] : row));
    assert.deepEqual(answer("=SVM(A1:B6,C1:C6)", failing), [["#DIV/0!"]]);
    assert.deepEqual(answer("=SVM(A1:B6,C1:C6,NA(),1/0)"), [["#N/A"]]);
    assert.deepEqual(answer('=SVM(A1:B6,C1:C6,"rbf",1/0,NA())'), [["#DIV/0!"]]);
  });
});

describe("SVM's bounds", () => {
  it("holds MAX_ROWS rows and refuses one more with #NUM! before training", () => {
    assert.equal(MAX_ROWS, 2048);
    assert.ok(isWithinBounds(MAX_ROWS, 1, 2, 0) && !isWithinBounds(MAX_ROWS + 1, 1, 2, 0));
    const rows = Array.from({ length: MAX_ROWS + 1 }, (_, r): StoredCellValue[] => [r % 7, r % 2]);
    assert.deepEqual(answer(`=SVM(A1:A${MAX_ROWS + 1},B1:B${MAX_ROWS + 1},"linear",,,"n_support")`, rows), [["#NUM!"]]);
  });

  it("refuses with #NUM! where a prediction's work passes MAX_WORK: 222953 points over 400 rows of two classes, not 222954", () => {
    assert.equal(MAX_WORK, 2 ** 28);
    assert.equal(predictionWork(400, 1, 2, 1), 1204);
    assert.ok(isWithinBounds(400, 1, 2, 222953) && !isWithinBounds(400, 1, 2, 222954));
    const rows = Array.from({ length: 400 }, (_, r): StoredCellValue[] => [r % 7, r % 2]);
    assert.deepEqual(answer('=SVM.PREDICT(A1:A400,B1:B400,SEQUENCE(222954),"linear")', rows), [["#NUM!"]]);
  });

  it("charges every pair a point walks: 31 points over 2048 rows of 2048 classes, not 32", () => {
    assert.equal(predictionWork(2048, 1, 2048, 1), 8390656);
    assert.ok(isWithinBounds(2048, 1, 2048, 31) && !isWithinBounds(2048, 1, 2048, 32));
    assert.deepEqual(answer("=SVM.PREDICT(SEQUENCE(2048),SEQUENCE(2048),SEQUENCE(32))", [[0]]), [["#NUM!"]]);
    assert.ok(isWithinBounds(2048, 1, 1, 32));
  });

  it("answers #NUM! for a prediction or decision that is not finite", () => {
    assert.deepEqual(answer('=SVM.PREDICT(A1:B6,C1:C6,{1E300,1E300},"poly")'), [["#NUM!"]]);
    assert.deepEqual(answer('=SVM.PREDICT(A1:B6,C1:C6,{1E300,1E300},"poly",,,"decision")'), [["#NUM!"]]);
    assert.notDeepEqual(answer('=SVM.PREDICT(A1:B6,C1:C6,{1,1},"poly")'), [["#NUM!"]]);
  });

  it("decodes point by point, and stops at the first point whose values are not finite", () => {
    const data = { labels: [0, 1, 0, 1], rows: [[0], [1], [2], [3]], byRows: false };
    const fit = trainedSvm(data, "classification", 1, { kernel: "poly", gamma: 1 });
    assert.ok(!isSpreadsheetErrorValue(fit));
    const points: number[][] = [[1e300], [0]];
    Object.defineProperty(points, 1, { get: () => assert.fail("the next point should not be read") });
    assert.deepEqual(svmPrediction(fit, points, "predict", false), NUM_ERROR);
    assert.deepEqual(svmPrediction(fit, [[0], [3]], "predict", false), [[0], [1]]);
  });

  it("stops a solve that runs out of work, which the formulas answer with #NUM!", () => {
    const [first] = CASES;
    assert.ok(first);
    const kernel = trainingKernel({ kernel: "linear", gamma: 1 }, first.x);
    const problem = { rows: first.x.map((_, i) => i), signs: first.y.map((code) => (code === 0 ? 1 : -1)), p: first.x.map(() => -1), cost: 1, eps: 1e-3 };
    assert.ok(solveSmo(problem, kernel, { left: MAX_WORK }));
    assert.equal(solveSmo(problem, kernel, { left: first.x.length }), undefined);
  });
});
