// MNLOGIT, MNLOGIT.PREDICT and ORDLOGIT, which Excel and Google Sheets do not have, against statsmodels'
// MNLogit and OrderedModel (fixtures/class-regression-reference.json, from
// tests/tools/generate_class_regression_reference.py). MNLogit is fitted by Newton's method as here, so
// it agrees to rounding; OrderedModel's score and Hessian are numerical, so its optimum and errors agree to
// its step, and the log-likelihood tightly. Then two-class cross-checks against LOGIT, the argument rules
// both ways, and generated properties, which print their seed; rerun them with CLASS_REGRESSION_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { classData, orderedCodes, pointsOf, sortedCodes } from "../../src/engine/functions/class-data-math.ts";
import { NA_ERROR, REF_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";

// The same Newton iteration in another order of floating-point operations.
const SAME_ITERATION = 1e-9;
// statsmodels' OrderedModel optimum, reached with a numerical gradient.
const NUMERICAL_OPTIMUM = 1e-6;
// statsmodels' OrderedModel errors, from a numerical Hessian.
const NUMERICAL_HESSIAN = 1e-5;
// statsmodels' MNLogit LL-Null comes from fitting the constant-only model, which stops a little short of
// its closed form Σ n_k ln(n_k/n) that the engine answers; the LLR p-value inherits the gap.
const NULL_FIT = 1e-7;
const WIDTH = 7;

type Label = number | string;

interface MnlogitCase {
  kind: "mnlogit";
  xs: number[][];
  ys: Label[];
  classes: Label[];
  params: number[][];
  bse: number[][];
  prsquared: number;
  llf: number;
  llnull: number;
  llr_pvalue: number;
  df_model: number;
  df_resid: number;
  points: number[][];
  probabilities: number[][];
}

interface OrdlogitCase {
  kind: "ordlogit";
  xs: number[][];
  ys: Label[];
  classes: Label[];
  distr: string;
  params: number[];
  bse: number[];
  prsquared: number;
  llf: number;
  llnull: number;
  llr_pvalue: number;
  df_model: number;
  df_resid: number;
}

const field = (value: object, name: string): unknown => Reflect.get(value, name);
const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((cell) => typeof cell === "number");
const isMatrix = (value: unknown): value is number[][] => Array.isArray(value) && value.every(isNumbers);
const isLabels = (value: unknown): value is Label[] => Array.isArray(value) && value.every((cell) => typeof cell === "number" || typeof cell === "string");
const isCommon = (value: unknown): value is object =>
  isObject(value) && isMatrix(field(value, "xs")) && isLabels(field(value, "ys")) && isLabels(field(value, "classes"));
const isMnlogitCase = (value: unknown): value is MnlogitCase =>
  isCommon(value) && field(value, "kind") === "mnlogit" && isMatrix(field(value, "params")) && isMatrix(field(value, "probabilities"));
const isOrdlogitCase = (value: unknown): value is OrdlogitCase =>
  isCommon(value) && field(value, "kind") === "ordlogit" && typeof field(value, "distr") === "string" && isNumbers(field(value, "params"));
const isCase = (value: unknown): value is MnlogitCase | OrdlogitCase => isMnlogitCase(value) || isOrdlogitCase(value);

const FIXTURE = "class-regression-reference.json";
const mnlogitCases = referenceCases(FIXTURE, isCase).filter(isMnlogitCase);
const ordlogitCases = referenceCases(FIXTURE, isCase).filter(isOrdlogitCase);

const LETTER_A = 65;
const columnLetter = (index: number): string => String.fromCodePoint(LETTER_A + index);
const rowsOf = (ys: readonly StoredCellValue[], xs: number[][]): StoredCellValue[][] => ys.map((y, row) => [y, ...(xs[row] ?? [])]);
const ranges = (rows: number, variables: number): string => `A1:A${rows}, B1:${columnLetter(variables)}${rows}`;
const literal = (label: CellValue): string => (typeof label === "string" ? `"${label}"` : String(label));
const arrayOf = (labels: readonly CellValue[]): string => `{${labels.map(literal).join(",")}}`;

const numberAt = (table: CellValue[][], row: number, col: number): number => {
  const cell = table[row]?.[col];
  assert.equal(typeof cell, "number", `cell ${row},${col} is ${String(cell)}`);
  return typeof cell === "number" ? cell : Number.NaN;
};

const near = (actual: number, expected: number, tolerance: number, label: string): void =>
  assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${label}: ${actual} vs ${expected}`);

const HEADER = ["coef", "std err", "z", "P>|z|", "[0.025", "0.975]"];

/** The rows under the coefficients: label and value. */
function expectLikelihoodRows(table: CellValue[][], from: number, reference: MnlogitCase | OrdlogitCase, tolerance: number): void {
  const nullTolerance = reference.kind === "mnlogit" ? NULL_FIT : tolerance;
  const expected: [string, number][] = [
    ["Pseudo R-squ.", reference.prsquared],
    ["Log-Likelihood", reference.llf],
    ["LL-Null", reference.llnull],
    ["LLR p-value", reference.llr_pvalue],
    ["No. Observations", reference.ys.length],
    ["Df Residuals", reference.df_resid],
    ["Df Model", reference.df_model],
  ];
  expected.forEach(([label, value], offset) => {
    assert.equal(table[from + offset]?.[0], label);
    near(numberAt(table, from + offset, 1), value, label === "LLR p-value" ? nullTolerance : tolerance, label);
  });
}

describe("MNLOGIT against statsmodels' MNLogit", () => {
  mnlogitCases.forEach((reference, index) => {
    it(`case ${index}: ${reference.classes.length} classes, ${reference.ys.length} rows, ${reference.xs[0]?.length} x`, () => {
      const variables = reference.xs[0]?.length ?? 0;
      const table = spilledBeside(`=MNLOGIT(${ranges(reference.ys.length, variables)})`, rowsOf(reference.ys, reference.xs));
      const block = variables + 2;
      reference.params.forEach((params, m) => {
        assert.deepEqual(table[m * block], [`y=${String(reference.classes[m + 1])}`, ...HEADER]);
        assert.deepEqual(
          table.slice(m * block + 1, (m + 1) * block).map((row) => row[0]),
          ["const", ...Array.from({ length: variables }, (_, j) => `x${j + 1}`)],
        );
        params.forEach((value, j) => near(numberAt(table, m * block + 1 + j, 1), value, SAME_ITERATION, `coef ${m},${j}`));
        reference.bse[m]?.forEach((value, j) => near(numberAt(table, m * block + 1 + j, 2), value, SAME_ITERATION, `bse ${m},${j}`));
      });
      expectLikelihoodRows(table, reference.params.length * block, reference, SAME_ITERATION);
    });
  });

  mnlogitCases.slice(0, 4).forEach((reference, index) => {
    it(`part "coef" spills the coefficients a column per class (case ${index})`, () => {
      const variables = reference.xs[0]?.length ?? 0;
      const table = spilledBeside(`=MNLOGIT(${ranges(reference.ys.length, variables)}, FALSE, "coef")`, rowsOf(reference.ys, reference.xs));
      assert.deepEqual(table[0], ["", ...reference.classes.slice(1)]);
      reference.params.forEach((params, m) => params.forEach((value, j) => near(numberAt(table, j + 1, m + 1), value, SAME_ITERATION, `coef ${m},${j}`)));
    });
  });
});

describe("MNLOGIT.PREDICT against statsmodels' MNLogit.predict", () => {
  mnlogitCases.forEach((reference, index) => {
    it(`case ${index}: ${reference.points.length} points`, () => {
      const variables = reference.xs[0]?.length ?? 0;
      const points = reference.points.map((point) => point.join(",")).join(";");
      const table = spilledBeside(`=MNLOGIT.PREDICT(${ranges(reference.ys.length, variables)}, {${points}})`, rowsOf(reference.ys, reference.xs));
      assert.deepEqual(table[0], reference.classes);
      reference.probabilities.forEach((row, r) => row.forEach((value, k) => near(numberAt(table, r + 1, k), value, SAME_ITERATION, `point ${r} class ${k}`)));
    });
  });
});

const isTextClasses = (classes: readonly Label[]): boolean => classes.some((label) => typeof label === "string");

describe("ORDLOGIT against statsmodels' OrderedModel", () => {
  ordlogitCases.forEach((reference, index) => {
    it(`case ${index}: ${reference.distr}, ${reference.classes.length} classes, ${reference.ys.length} rows`, () => {
      const variables = reference.xs[0]?.length ?? 0;
      const order = isTextClasses(reference.classes) ? `, ${arrayOf(reference.classes)}` : "";
      const formula = `=ORDLOGIT(${ranges(reference.ys.length, variables)}, "${reference.distr}", FALSE${order})`;
      const table = spilledBeside(formula, rowsOf(reference.ys, reference.xs));
      const thresholds = reference.classes.slice(1).map((label, k) => `${String(reference.classes[k])}/${String(label)}`);
      assert.deepEqual(table[0], ["", ...HEADER]);
      assert.deepEqual(
        table.slice(1, reference.params.length + 1).map((row) => row[0]),
        [...Array.from({ length: variables }, (_, j) => `x${j + 1}`), ...thresholds],
      );
      reference.params.forEach((value, j) => near(numberAt(table, j + 1, 1), value, NUMERICAL_OPTIMUM, `param ${j}`));
      reference.bse.forEach((value, j) => near(numberAt(table, j + 1, 2), value, NUMERICAL_HESSIAN, `bse ${j}`));
      expectLikelihoodRows(table, reference.params.length + 1, reference, SAME_ITERATION);
    });
  });
});

/** Two-class data with overlap: y is 1 more often as x grows. */
const TWO_CLASS = {
  ys: [0, 0, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1],
  xs: [[0.1], [0.4], [0.5], [0.9], [1.2], [1.4], [1.6], [1.9], [2.1], [2.4], [2.8], [3.1]],
};

describe("two classes, against LOGIT", () => {
  const rows = rowsOf(TWO_CLASS.ys, TWO_CLASS.xs);
  const logit = spilledBeside(`=LOGIT(${ranges(12, 1)})`, rows);

  it("MNLOGIT's one block is LOGIT's table, and its summary rows are LOGIT's", () => {
    const table = spilledBeside(`=MNLOGIT(${ranges(12, 1)})`, rows);
    [1, 2].forEach((row) => [1, 2, 3, 4, 5, 6].forEach((col) => near(numberAt(table, row, col), numberAt(logit, row, col), SAME_ITERATION, `${row},${col}`)));
    [3, 4, 5, 6, 7, 8, 9].forEach((row) => near(numberAt(table, row, 1), numberAt(logit, row, 1), SAME_ITERATION, `summary ${row}`));
  });

  it("ORDLOGIT's coefficient is LOGIT's, and its threshold LOGIT's constant negated", () => {
    const table = spilledBeside(`=ORDLOGIT(${ranges(12, 1)})`, rows);
    near(numberAt(table, 1, 1), numberAt(logit, 2, 1), SAME_ITERATION, "slope");
    near(numberAt(table, 2, 1), -numberAt(logit, 1, 1), SAME_ITERATION, "threshold");
    assert.equal(table[2]?.[0], "0/1");
  });

  it("MNLOGIT.PREDICT's probabilities are LOGIT.PREDICT's, beside their complement", () => {
    const table = spilledBeside(`=MNLOGIT.PREDICT(${ranges(12, 1)}, {0.5;2})`, rows);
    const binary = spilledBeside(`=LOGIT.PREDICT(${ranges(12, 1)}, {0.5;2})`, rows);
    assert.deepEqual(table[0], [0, 1]);
    [0, 1].forEach((r) => {
      near(numberAt(table, r + 1, 1), numberAt(binary, r, 0), SAME_ITERATION, `p ${r}`);
      near(numberAt(table, r + 1, 0) + numberAt(table, r + 1, 1), 1, SAME_ITERATION, `sum ${r}`);
    });
  });
});

/** Three classes, text labels, overlapping in x. */
const THREE = {
  ys: ["mid", "low", "high", "mid", "low", "high", "mid", "high", "low", "mid", "high", "low", "mid", "high", "low"],
  xs: [[1.1], [0.2], [2.5], [0.9], [1.4], [2.1], [1.7], [1.2], [0.4], [2.2], [2.9], [0.8], [1.5], [1.9], [0.1]],
};
const THREE_ORDER = '{"low","mid","high"}';

const first = (formula: string, rows: StoredCellValue[][]): CellValue => spilledBeside(formula, rows)[0]?.[0] ?? "";

const rows = rowsOf(THREE.ys, THREE.xs);

describe("the argument rules", () => {
  it("sorts text classes as SORT does, the first the reference", () => {
    const table = spilledBeside(`=MNLOGIT(${ranges(15, 1)})`, rows);
    assert.equal(table[0]?.[0], "y=low");
    assert.equal(table[3]?.[0], "y=mid");
    assert.deepEqual(spilledBeside(`=MNLOGIT.PREDICT(${ranges(15, 1)}, 1)`, rows)[0], ["high", "low", "mid"]);
  });

  it("names the blocks and variables from a header row", () => {
    const table = spilledBeside(`=MNLOGIT(A1:A16, B1:B16, TRUE)`, [["plan", "age"], ...rows]);
    assert.deepEqual(
      table.slice(0, 3).map((row) => row[0]),
      ["plan=low", "const", "age"],
    );
    const ordinal = spilledBeside(`=ORDLOGIT(A1:A16, B1:B16, , TRUE, ${THREE_ORDER})`, [["plan", "age"], ...rows]);
    assert.deepEqual(
      ordinal.slice(0, 4).map((row) => row[0]),
      ["plan", "age", "low/mid", "mid/high"],
    );
  });

  it("leaves out a row with a blank y or x", () => {
    const whole = spilledBeside(`=MNLOGIT(${ranges(15, 1)})`, rows);
    const gapped = spilledBeside(`=MNLOGIT(${ranges(17, 1)})`, [...rows.slice(0, 4), ["", 3], ["mid", ""], ...rows.slice(4)]);
    assert.deepEqual(gapped, whole);
  });

  it("reads y as a row, with a row of x per variable", () => {
    const byRows = spilledBeside(`=MNLOGIT(A1:O1, A2:O2)`, [THREE.ys, THREE.xs.map(([x = 0]) => x)]);
    assert.deepEqual(byRows, spilledBeside(`=MNLOGIT(${ranges(15, 1)})`, rows));
  });

  it("orders an ordinal outcome by the order given, and reversing it negates the coefficient", () => {
    const forward = spilledBeside(`=ORDLOGIT(${ranges(15, 1)}, , , ${THREE_ORDER})`, rows);
    const backward = spilledBeside(`=ORDLOGIT(${ranges(15, 1)}, , , {"high","mid","low"})`, rows);
    near(numberAt(backward, 1, 1), -numberAt(forward, 1, 1), SAME_ITERATION, "slope");
    near(numberAt(backward, 4, 1), numberAt(forward, 4, 1), SAME_ITERATION, "log-likelihood");
  });

  it("takes distr without regard to case, probit apart from logit", () => {
    const upper = spilledBeside(`=ORDLOGIT(${ranges(15, 1)}, "PROBIT", , ${THREE_ORDER})`, rows);
    const lower = spilledBeside(`=ORDLOGIT(${ranges(15, 1)}, "probit", , ${THREE_ORDER})`, rows);
    const logit = spilledBeside(`=ORDLOGIT(${ranges(15, 1)}, , , ${THREE_ORDER})`, rows);
    assert.deepEqual(upper, lower);
    assert.notEqual(numberAt(lower, 1, 1), numberAt(logit, 1, 1));
  });
});

describe("the argument rules", () => {
  it("answers the errors of its arguments", () => {
    const cases: [string, StoredCellValue[][], string][] = [
      [`=ORDLOGIT(${ranges(15, 1)})`, rows, "#VALUE!"],
      [`=ORDLOGIT(${ranges(15, 1)}, , , {"low","mid"})`, rows, "#VALUE!"],
      [`=ORDLOGIT(${ranges(15, 1)}, , , {"low","mid","high","LOW"})`, rows, "#VALUE!"],
      [`=ORDLOGIT(${ranges(15, 1)}, "cloglog", , ${THREE_ORDER})`, rows, "#VALUE!"],
      [`=MNLOGIT(${ranges(15, 1)}, , "params")`, rows, "#VALUE!"],
      [`=MNLOGIT(A1:A15, B1:B14)`, rows, "#REF!"],
      [`=MNLOGIT(${ranges(15, 1)})`, [["low", "x"], ...rows.slice(1)], "#VALUE!"],
      [`=MNLOGIT(${ranges(15, 1)})`, [["low", "=1/0"], ...rows.slice(1)], "#DIV/0!"],
      [`=MNLOGIT(${ranges(15, 1)})`, [["=NA()", 1], ...rows.slice(1)], "#N/A"],
      [`=MNLOGIT.PREDICT(${ranges(15, 1)}, {1,2})`, rows, "#REF!"],
    ];
    cases.forEach(([formula, data, expected]) => assert.equal(String(first(formula, data)), expected, formula));
  });

  it("answers #DIV/0! for a single class and #NUM! for separated classes", () => {
    const single = rowsOf(
      THREE.ys.map(() => "mid"),
      THREE.xs,
    );
    assert.equal(String(first(`=MNLOGIT(${ranges(15, 1)})`, single)), "#DIV/0!");
    assert.equal(String(first(`=ORDLOGIT(${ranges(15, 1)}, , , ${THREE_ORDER})`, single)), "#DIV/0!");
    const separated = rowsOf(
      THREE.xs.map(([x = 0]) => (x < 1 ? "low" : x < 2 ? "mid" : "high")),
      THREE.xs,
    );
    assert.equal(String(first(`=MNLOGIT(${ranges(15, 1)})`, separated)), "#NUM!");
    assert.equal(String(first(`=ORDLOGIT(${ranges(15, 1)}, , , ${THREE_ORDER})`, separated)), "#NUM!");
  });

  it("predicts at the known x when new_x is left out, each row summing to 1", () => {
    const table = spilledBeside(`=MNLOGIT.PREDICT(${ranges(15, 1)})`, rows);
    assert.equal(table.length, 16);
    table.slice(1).forEach((row, r) =>
      near(
        row.reduce<number>((sum, cell) => sum + (typeof cell === "number" ? cell : Number.NaN), 0),
        1,
        SAME_ITERATION,
        `row ${r}`,
      ),
    );
  });
});

describe("class-data-math", () => {
  it("reads labels and x rows, TRUE and FALSE as 1 and 0, blank rows left out", () => {
    assert.deepEqual(classData([[true], [""], ["b"], [2]], [[1], [5], [""], [3]]), { labels: [1, 2], rows: [[1], [3]], byRows: false });
    assert.deepEqual(classData([[]], [[]]), REF_ERROR);
    assert.deepEqual(classData([[1], [2]], [[1, 2], [3]]), REF_ERROR);
    assert.deepEqual(classData([[1], [2]], [[1], [true]]), VALUE_ERROR);
    assert.deepEqual(classData([[1], [NA_ERROR]], [[1], [2]]), NA_ERROR);
    assert.deepEqual(classData([[1, 2, 3]], [[4, 5, 6]]), { labels: [1, 2, 3], rows: [[4], [5], [6]], byRows: true });
  });

  it("codes labels in SORT's order, numbers before text, text without regard to case", () => {
    assert.deepEqual(sortedCodes(["b", 2, "A", 10, "b"]), { codes: [3, 0, 2, 1, 3], classes: [2, 10, "A", "b"] });
    assert.deepEqual(sortedCodes([]), { codes: [], classes: [] });
  });

  it("codes an ordinal outcome by its order, or numbers as numbers", () => {
    assert.deepEqual(orderedCodes([3, 1, 2], null), { codes: [2, 0, 1], classes: [1, 2, 3] });
    assert.deepEqual(orderedCodes(["a"], null), VALUE_ERROR);
    assert.deepEqual(orderedCodes(["Hi", "lo"], ["LO", "", "unused", "hi"]), { codes: [1, 0], classes: ["LO", "hi"] });
    assert.deepEqual(orderedCodes(["a"], [NA_ERROR]), NA_ERROR);
    assert.deepEqual(orderedCodes(["a"], [true, "a"]), { codes: [0], classes: ["a"] });
    assert.deepEqual(orderedCodes(["a"], ["a", "A"]), VALUE_ERROR);
    assert.deepEqual(orderedCodes(["a", "b"], ["a"]), VALUE_ERROR);
  });

  it("reads points a row each, or a column each when y was a row", () => {
    assert.deepEqual(
      pointsOf(
        [
          [1, 2],
          [3, 4],
        ],
        2,
        false,
      ),
      [
        [1, 2],
        [3, 4],
      ],
    );
    assert.deepEqual(
      pointsOf(
        [
          [1, 2],
          [3, 4],
        ],
        2,
        true,
      ),
      [
        [1, 3],
        [2, 4],
      ],
    );
    assert.deepEqual(pointsOf([[1, 2, 3]], 2, false), REF_ERROR);
    assert.deepEqual(pointsOf([[1, "x"]], 2, false), VALUE_ERROR);
    assert.deepEqual(pointsOf([[1, NA_ERROR]], 2, false), NA_ERROR);
  });
});

const baseSeed = Number(process.env["CLASS_REGRESSION_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 12;
const LABELS = ["ant", "Bee", "cat", "Dog"];

/** Classes drawn from a noisy latent score, every class present. */
function generated(random: Random): { ys: string[]; xs: number[][] } {
  const n = 30 + Math.floor(random() * 40);
  const classes = 3 + Math.floor(random() * 2);
  const xs = Array.from({ length: n }, () => [Math.round((random() * 4 - 2) * 100) / 100, Math.round((random() * 4 - 2) * 100) / 100]);
  const ys = xs.map(([a = 0, b = 0]) => LABELS[Math.min(classes - 1, Math.max(0, Math.floor(a - 0.5 * b + (random() * 3 - 1.5) + classes / 2)))] ?? "ant");
  const present = new Set(ys);
  return present.size === classes ? { ys, xs } : generated(random);
}

describe(`generated data (CLASS_REGRESSION_SEED=${baseSeed})`, () => {
  it("MNLOGIT's log-likelihood does not depend on which class is the reference", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: TRIALS }).forEach((_, trial) => {
      const { ys, xs } = generated(random);
      const renamed = ys.map((label) => (label === "ant" ? "zebra" : label));
      const fitted = (labels: string[]): CellValue[][] => spilledBeside(`=MNLOGIT(${ranges(ys.length, 2)})`, rowsOf(labels, xs));
      const [original, relabelled] = [fitted(ys), fitted(renamed)];
      // A small class the x separate is #NUM! whichever class is the reference.
      if (original[0]?.[0] === "#NUM!") return assert.equal(relabelled[0]?.[0], "#NUM!", `trial ${trial}`);
      const at = original.findIndex((row) => row[0] === "Log-Likelihood");
      near(numberAt(relabelled, at, 1), numberAt(original, at, 1), SAME_ITERATION, `trial ${trial}`);
    });
  });

  it("ORDLOGIT: reversing the order negates every coefficient and keeps the log-likelihood", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: TRIALS }).forEach((_, trial) => {
      const { ys, xs } = generated(random);
      const classes = LABELS.filter((label) => ys.includes(label));
      const fitted = (order: string[]): CellValue[][] => spilledBeside(`=ORDLOGIT(${ranges(ys.length, 2)}, , , ${arrayOf(order)})`, rowsOf(ys, xs));
      const [forward, backward] = [fitted(classes), fitted(classes.toReversed())];
      [1, 2].forEach((row) => near(numberAt(backward, row, 1), -numberAt(forward, row, 1), NUMERICAL_OPTIMUM, `trial ${trial} x${row}`));
      const at = forward.findIndex((row) => row[0] === "Log-Likelihood");
      near(numberAt(backward, at, 1), numberAt(forward, at, 1), SAME_ITERATION, `trial ${trial} log-likelihood`);
      assert.equal(forward[0]?.length, WIDTH);
    });
  });
});
