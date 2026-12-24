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
import { gammaOf, gramWork, trainingKernel, type KernelSetting } from "../../src/engine/functions/svm-kernel-math.ts";
import { fitSvc, ovrDecision, votedClass } from "../../src/engine/functions/svm-math.ts";
import { solveSmo, type SolverProblem, type TrainingKernel } from "../../src/engine/functions/svm-solver-math.ts";
import { fitsBounds, isWithinBounds, MAX_ROWS, MAX_WORK, predictionWork, svmPrediction, trainedSvm } from "../../src/engine/functions/svm-table-math.ts";
import { isSpreadsheetErrorValue, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { MAX_TABLE_CELLS } from "../../src/engine/cellArray.ts";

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
/** A spill's numbers, failing on any cell that is not a number. */
function numbers(cells: CellValue[][]): number[][] {
  assert.ok(
    cells.every((row) => row.every((cell) => typeof cell === "number")),
    "every cell a number",
  );
  return cells.map((row) => row.map(Number));
}
/** A one-column spill's numbers, failing unless every row holds exactly one number. */
function columnOf(cells: CellValue[][], what: string): number[] {
  assert.ok(
    cells.every((row) => row.length === 1 && typeof row[0] === "number"),
    `${what}: one number per row`,
  );
  return cells.map((row) => Number(row[0]));
}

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
  assertClose(columnOf(partOf(c, "intercept"), "intercept"), c.intercept, "intercept");
  if (c.support.length === 0) {
    ["dual_coef", "support_vectors"].forEach((part) => assert.deepEqual(partOf(c, part), [["#CALC!"]], part));
    return;
  }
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
  if (c.task === "regression") return assertClose(columnOf(call("predict"), "predict"), c.predict, "predict");
  assert.deepEqual(
    call("predict"),
    c.predict.map((value) => [value]),
    "predict",
  );
  const decision = c.decision ?? [];
  if (isNumbers(decision)) return assertClose(columnOf(call("decision"), "decision"), decision, "decision");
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
  it("covers every kernel, both tasks, two and three classes, every setting, and the named edges", () => {
    const settings = ["C 1.0, gamma scale", "C 10.0, gamma auto", "C 0.5, gamma 0.7"];
    ["rbf", "linear", "poly"].forEach((kernel) =>
      ["two classes", "three classes", "regression"].forEach((shape) =>
        settings.forEach((setting) =>
          assert.ok(
            CASES.some((c) => c.name === `${kernel}, ${shape}, ${setting}`),
            `${kernel}, ${shape}, ${setting}`,
          ),
        ),
      ),
    );
    assert.ok(CASES.filter((c) => c.name.includes("two classes")).every((c) => c.n_support.length === 2));
    const atBound = (c: SvmCase): boolean => c.dual_coef.flat().length > 0 && c.dual_coef.flat().every((value) => Math.abs(value) === c.C);
    assert.ok(EDGES.some((c) => c.support.length === 0) && EDGES.some(atBound));
    assert.deepEqual(
      EDGES.map((c) => c.name),
      [
        "shrinking and unshrinking over many iterations",
        "a vote tie one-vs-one and one-vs-rest break differently",
        "every support vector at its bound",
        "a constant target with no support vector",
        "x with no spread",
        "gamma 0",
        "poly with gamma auto, regression",
        "a kernel entry that overflows float32 when doubled",
        "a kernel matrix overflowing float32, so a gradient is NaN and a later bound replaces it, classification",
        "a kernel matrix overflowing float32, so a gradient is NaN and a later bound replaces it, regression",
      ],
    );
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
    assert.deepEqual(spilledBeside(`${call.slice(0, -1)},"decision")`, rows)[0], TEXT_CLASSES);
    assert.deepEqual(answer("=SVM.PREDICT(A1:B6,C1:C6,D1:E2)").length, 2);
    assert.deepEqual(answer("=SVM.PREDICT(A1:B6,C1:C6)"), answer("=SVM.PREDICT(A1:B6,C1:C6,A1:B6)"));
    assert.deepEqual(answer("=SVM(A1:B6,C1:C6)"), [[0], [3], [5], [1], [2], [4]]);
    assert.deepEqual(answer("=SVM(A1:B6,C1:C6)"), answer('=SVM(A1:B6,C1:C6,,,,"support")'));
    assert.deepEqual(answer('=SVM(A1:B6,C1:C6,,,,"dual_coef")'), [[-1, -1, -1, 1, 1, 1]]);
    const byColumns = answer("=SVM.PREDICT(A1:B6,C1:C6,D1:E2)");
    assert.deepEqual(answer("=SVM.PREDICT(TRANSPOSE(A1:B6),TRANSPOSE(C1:C6),TRANSPOSE(D1:E2))"), [byColumns.map(([value]) => value ?? "")]);
  });

  it("counts support positions among the rows kept: a row left out shifts the rows after it", () => {
    const gapped = [...TRAINING.slice(0, 2), [3, "", "no"], ...TRAINING.slice(2)];
    const kept = answer('=SVM(A1:B6,C1:C6,"linear",,,"support")');
    assert.ok(kept.flat().some((row) => typeof row === "number" && row >= 2));
    assert.deepEqual(answer('=SVM(A1:B7,C1:C7,"linear",,,"support")', gapped), kept);
  });

  it("reads gamma as a word in any case or a number from 0, and refuses others", () => {
    assert.deepEqual(answer('=SVM(A1:B6,C1:C6,,,"SCALE","intercept")'), answer('=SVM(A1:B6,C1:C6,,,,"intercept")'));
    assert.deepEqual(answer('=SVM(A1:B6,C1:C6,,,0,"n_iter")'), [[3]]);
    const byDefaults = columnOf(answer('=SVM.PREDICT({0;1},{0;1},,,,,"decision")', [[0]]), "rbf, gamma scale");
    assertClose(byDefaults, [-0.9816843611112658, 0.9816843611112658], "rbf, gamma scale");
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

/** A solve's problem and kernel over one-column rows. */
function solveOf(x: number[], signs: number[], p: number[], setting: KernelSetting = { kernel: "linear", gamma: 1 }) {
  const problem: SolverProblem = { rows: x.map((_, i) => i), signs, p, cost: 1, eps: 1e-3 };
  return {
    problem,
    kernel: trainingKernel(
      setting,
      x.map((value) => [value]),
    ),
  };
}

describe("SVM's limits, case by case", () => {
  it("holds a kernel matrix of MAX_WORK units and refuses a wider one, whatever the rows", () => {
    assert.equal(gramWork(MAX_ROWS, 63), MAX_WORK);
    assert.ok(isWithinBounds(MAX_ROWS, 63, 2, 0) && !isWithinBounds(MAX_ROWS, 64, 2, 0));
  });

  it("counts the classes as the fit codes them, and refuses too many rows before coding them", () => {
    const data = { labels: ["a", "A", "b", "B"], rows: [[0], [1], [2], [3]], byRows: false };
    const points = Math.floor(MAX_WORK / predictionWork(4, 1, 2, 1));
    assert.ok(fitsBounds(data, "classification", points) && !isWithinBounds(4, 1, 4, points));
    assert.ok(!fitsBounds(data, "classification", points + 1));
    const many = { rows: Array.from({ length: MAX_ROWS + 1 }, () => [0]), byRows: false, labels: [] };
    Object.defineProperty(many, "labels", { get: () => assert.fail("the labels should not be coded") });
    assert.equal(fitsBounds(many, "classification", 0), false);
  });
});

describe("SVM's running budget", () => {
  it("finishes a solve on exactly the work it charges and fails one unit short, a solve of no step included", () => {
    // Counted by hand: reads of the diagonal, each working-set scan and its column, the step's columns, Ḡ's columns, rho.
    const solves = [
      { ...solveOf([0, 0.6], [1, -1], [-1, -1]), charged: 30 },
      { ...solveOf([0, 1, 0, 1], [1, 1, -1, -1], [0.1, 0.1, 0.1, 0.1]), charged: 32 },
    ];
    solves.forEach(({ problem, kernel, charged }, k) => {
      const budget = { left: MAX_WORK };
      const solution = solveSmo(problem, kernel, budget);
      assert.ok(solution, `solve ${k}`);
      if (k === 1) assert.equal(solution.iterations, 0);
      assert.equal(MAX_WORK - budget.left, charged, `solve ${k} charged`);
      const exact = { left: charged };
      assert.ok(solveSmo(problem, kernel, exact), `solve ${k} on its work`);
      assert.equal(exact.left, 0);
      assert.equal(solveSmo(problem, kernel, { left: charged - 1 }), undefined, `solve ${k} one unit short`);
    });
  });

  it("charges a fit that shrinks and unshrinks for its shrinking scans and its gradient reconstruction", () => {
    const shrinking = EDGES.find((c) => c.name === "shrinking and unshrinking over many iterations");
    assert.ok(shrinking);
    const budget = { left: MAX_WORK };
    const kernel = trainingKernel({ kernel: "linear", gamma: shrinking.gamma_value }, shrinking.x);
    assert.ok(fitSvc(shrinking.y, 2, shrinking.C, kernel, budget));
    assert.equal(MAX_WORK - budget.left, 31243);
  });

  it("charges both shrinking scans over every variable once unshrinking restores them", () => {
    const poly = CASES.find((c) => c.name === "poly, two classes, C 10.0, gamma auto");
    assert.ok(poly);
    const kernel = trainingKernel({ kernel: "poly", gamma: poly.gamma_value }, poly.x);
    assert.ok(fitSvc(poly.y, 2, poly.C, kernel, { left: 150303 }));
    assert.equal(fitSvc(poly.y, 2, poly.C, kernel, { left: 150302 }), undefined);
  });

  it("leaves the solver only what the kernel matrix does not use", () => {
    const data = (columns: number) => ({
      rows: Array.from({ length: MAX_ROWS }, () => Array<number>(columns).fill(0)),
      labels: Array<number>(MAX_ROWS).fill(1),
      byRows: false,
    });
    const setting: KernelSetting = { kernel: "linear", gamma: 1 };
    assert.equal(trainedSvm(data(63), "regression", 1, setting), NUM_ERROR);
    const fit = trainedSvm(data(62), "regression", 1, setting);
    assert.ok(!isSpreadsheetErrorValue(fit) && fit.model.iterations[0] === 0);
  });

  it("votes a pair's zero decision to its second class, and counts it for its first one-vs-rest", () => {
    assert.equal(votedClass(3, [0, 0, 0]), 2);
    assert.deepEqual(ovrDecision(3, [0, 0, 0]), [2, 1, 0]);
  });
});

describe("SVM's budget across pairs", () => {
  it("carries one budget across every pair, so the last pair fails on what the earlier ones used", () => {
    const kernel = trainingKernel({ kernel: "linear", gamma: 1 }, [[0], [0], [0]]);
    const exact = { left: 90 };
    assert.ok(fitSvc([0, 1, 2], 3, 1, kernel, exact));
    assert.equal(exact.left, 0);
    assert.equal(fitSvc([0, 1, 2], 3, 1, kernel, { left: 89 }), undefined);
  });

  it("stops at the first pair the budget cannot finish, starting no later pair", () => {
    const base = trainingKernel({ kernel: "linear", gamma: 1 }, [[0], [1], [2]]);
    const read = new Set<number>();
    const kernel: TrainingKernel = { rounded: base.rounded, diagonal: (a) => (read.add(a), base.diagonal(a)) };
    assert.equal(fitSvc([0, 1, 2], 3, 1, kernel, { left: 0 }), undefined);
    assert.deepEqual([...read].sort(), [0, 1]);
  });
});

describe("SVM's prediction spill", () => {
  const fourClasses = (): ReturnType<typeof trainedSvm> => {
    const data = { rows: [[0], [1], [2], [3]], labels: [0, 1, 2, 3], byRows: false };
    return trainedSvm(data, "classification", 1, { kernel: "linear", gamma: 1 });
  };

  it("counts the class header in a decision spill, refusing it before any point is read", () => {
    const fit = fourClasses();
    assert.ok(!isSpreadsheetErrorValue(fit));
    const scoresFillTheSheet = MAX_TABLE_CELLS / 4;
    const points = Array.from({ length: scoresFillTheSheet }, () => [0]);
    Object.defineProperty(points, 0, { get: () => assert.fail("no point should be read") });
    assert.equal(svmPrediction(fit, points, "decision", false), NUM_ERROR);
    const fitting = svmPrediction(
      fit,
      Array.from({ length: scoresFillTheSheet - 1 }, () => [0]),
      "decision",
      false,
    );
    assert.ok(!isSpreadsheetErrorValue(fitting) && fitting.length === scoresFillTheSheet);
  });
});

describe("SVM's classes and data", () => {
  it("codes the classes as SORT does, in its order and with its identity, whatever order they come in", () => {
    const [x, y] = ["{0;1;2;3}", '{"z";"B";"a";"A"}'];
    assert.deepEqual(answer(`=SVM(${x},${y})`, [[0]]), [[2], [3], [1], [0]]);
    assert.deepEqual(answer(`=SVM.PREDICT(${x},${y},${x},,,,"decision")`, [[0]])[0], ["A", "B", "z"]);
    assert.deepEqual(answer(`=SVM.PREDICT(${x},${y})`, [[0]]), [["z"], ["B"], ["A"], ["A"]]);
  });

  it("answers #NUM! when no observation is complete", () => {
    assert.deepEqual(
      answer("=SVM(A1:A2,B1:B2)", [
        [0, ""],
        [1, ""],
      ]),
      [["#NUM!"]],
    );
  });
});

describe("SVM's non-finite results", () => {
  it("answers #NUM! for a fit whose intercept overflows, as scikit-learn refuses it", () => {
    assert.deepEqual(answer('=SVM({0;1},{1E308;1E308},,,,"n_iter","regression")', [[0]]), [["#NUM!"]]);
  });

  it("answers #NUM! for the whole spill where a one-vs-rest score overflows though every pair's value is finite", () => {
    assert.deepEqual(answer('=SVM.PREDICT({0;0.6;1.2},{0;1;2},{0;1.45E308},"linear",,,"decision")', [[0]]), [["#NUM!"]]);
  });

  it("doubles a same-sign pair's kernel entry in float, so a step that overflows it cycles as LIBSVM's does", () => {
    const kernel = trainingKernel({ kernel: "linear", gamma: 1 }, [
      [1.4e19, -4e18],
      [1.4e19, 4e18],
      [0, 0],
    ]);
    assert.equal(fitSvc([0, 0, 1], 2, 9e-39, kernel, { left: 500 }), undefined);
  });
});
