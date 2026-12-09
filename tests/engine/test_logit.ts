// LOGIT and LOGIT.PREDICT, which Excel does not have. Checked against statsmodels
// (fixtures/logit-reference.json, from tests/tools/generate_logit_reference.py), the argument rules
// both ways, and generated data against independent checks written here: the score vanishes at
// LOGIT's coefficients, the standard errors are the inverse information matrix's by cofactors, and a
// single x is #NUM! exactly when it separates the outcomes. Generated cases print their seed; rerun
// one with LOGIT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import { determinant, isFullRank, isSeparated, minor } from "./logitSeparation.ts";
import { isBinaryOutcome, nullLogLikelihood } from "../../src/engine/functions/logit-math.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";

const RELATIVE_TOLERANCE = 1e-9;
const ABSOLUTE_FLOOR = 1e-12;

const isClose = (actual: unknown, expected: number, tolerance = RELATIVE_TOLERANCE, floor = ABSOLUTE_FLOOR): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= tolerance * Math.abs(expected) + floor;

const sameCell = (actual: CellValue | undefined, expected: unknown): boolean =>
  typeof expected === "number" ? isClose(actual, expected) : actual === expected;

type Cell = number | string;

interface Prediction {
  formula: string;
  expected: number[];
}

interface LogitCase {
  formula: string;
  rows: Cell[][];
  expected: Cell[][];
  predict?: Prediction;
}

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;
const isCell = (cell: unknown): cell is Cell => typeof cell === "number" || typeof cell === "string";
const isRows = (value: unknown): value is Cell[][] => Array.isArray(value) && value.every((row) => Array.isArray(row) && row.every(isCell));
const isPrediction = (value: unknown): value is Prediction | undefined =>
  value === undefined || (isObject(value) && typeof Reflect.get(value, "formula") === "string" && isRows([Reflect.get(value, "expected")]));
const isLogitCase = (value: unknown): value is LogitCase =>
  isObject(value) &&
  typeof Reflect.get(value, "formula") === "string" &&
  isRows(Reflect.get(value, "rows")) &&
  isRows(Reflect.get(value, "expected")) &&
  isPrediction(Reflect.get(value, "predict"));

const cases = referenceCases("logit-reference.json", isLogitCase);

const expectTable = (formula: string, rows: StoredCellValue[][], expected: unknown[][]): void => {
  const answer = spilledBeside(formula, rows);
  assert.equal(answer.length, expected.length, `${formula}: ${answer.length} rows`);
  expected.forEach((row, r) =>
    row.forEach((cell, c) => assert.ok(sameCell(answer[r]?.[c], cell), `${formula} [${r},${c}]: ${String(answer[r]?.[c])} vs ${String(cell)}`)),
  );
};

describe("against statsmodels", () => {
  it("answers LOGIT's summary and LOGIT.PREDICT's probabilities for every case of the fixture", () => {
    cases.forEach(({ formula, rows, expected, predict }) => {
      expectTable(formula, rows, expected);
      if (predict)
        expectTable(
          predict.formula,
          rows,
          predict.expected.map((probability) => [probability]),
        );
    });
  });

  it("is #NUM! for every data set statsmodels warns it could not fit (perfectly or quasi-separated)", () => {
    const separated = referenceSeparated();
    assert.ok(separated.length > 0);
    separated.forEach(({ formula, rows }) => expectTable(formula, rows, [["#NUM!"]]));
  });

  it("covers the issue's example, a fit without a constant, headers, several regressors and predictions", () => {
    assert.ok(cases.some(({ expected }) => expected[1]?.[1] === -4.077713431087631 && expected[2]?.[2] === 0.6287208459453852));
    assert.ok(cases.some(({ formula }) => formula.includes(",FALSE")));
    assert.ok(cases.some(({ formula }) => formula.endsWith(",TRUE,TRUE)")));
    assert.ok(cases.some(({ expected }) => expected.filter((row) => /^x\d$/.test(String(row[0]))).length >= 3));
    assert.ok(cases.filter(({ predict }) => predict).length > 1);
  });
});

/** The fixture's data sets statsmodels could not fit. */
function referenceSeparated(): LogitCase[] {
  const fixture = new URL("./fixtures/logit-reference.json", import.meta.url);
  const parsed: unknown = JSON.parse(readFileSync(fixture, "utf8"));
  const separated: unknown = isObject(parsed) ? Reflect.get(parsed, "separated") : undefined;
  return Array.isArray(separated) ? separated.filter(isLogitCase) : [];
}

// The issue's example: hours studied and passed.
const HOURS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 1.75, 2, 2.25, 2.5, 2.75, 3, 3.25, 3.5, 4, 4.25, 4.5, 4.75, 5, 5.5];
const PASSED = [0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 1, 1, 1, 1, 1];
const EXAMPLE: StoredCellValue[][] = PASSED.map((passed, row) => [passed, HOURS[row] ?? 0]);
const LAST = EXAMPLE.length;

const firstCell = (formula: string, rows: StoredCellValue[][]): CellValue | undefined => spilledBeside(formula, rows)[0]?.[0];
const labelled = (table: CellValue[][], label: string): CellValue[] => table.find((row) => row[0] === label) ?? [];
const withCell = (rows: StoredCellValue[][], row: number, column: number, value: StoredCellValue): StoredCellValue[][] =>
  rows.map((cells, r) => (r === row ? cells.map((cell, c) => (c === column ? value : cell)) : cells));

describe("LOGIT's arguments", () => {
  it("fits known_x 1, 2, 3, … when it is left out, as OLS", () => {
    const counted = EXAMPLE.map(([passed], row) => [passed ?? 0, row + 1]);
    assert.deepEqual(spilledBeside(`=LOGIT(A1:A${LAST})`, counted), spilledBeside(`=LOGIT(A1:A${LAST},B1:B${LAST})`, counted));
  });

  it("answers what OLS answers for a blank, text or an error in the data, a known_x of another shape, and a bad flag", () => {
    [withCell(EXAMPLE, 3, 0, ""), withCell(EXAMPLE, 3, 1, "a"), withCell(EXAMPLE, 3, 1, "=1/0"), withCell(EXAMPLE, 3, 0, "=NA()")].forEach((rows) => {
      const ols = firstCell(`=OLS(A1:A${LAST},B1:B${LAST})`, rows);
      assert.match(String(ols), /^#/);
      assert.equal(firstCell(`=LOGIT(A1:A${LAST},B1:B${LAST})`, rows), ols);
    });
    assert.equal(firstCell(`=LOGIT(A1:A${LAST},B1:B${LAST - 1})`, EXAMPLE), "#REF!");
    assert.equal(firstCell(`=LOGIT(A1:A${LAST},B1:B${LAST},"x")`, EXAMPLE), "#VALUE!");
    assert.equal(firstCell(`=LOGIT.PREDICT(A1:A${LAST},B1:B${LAST},B1:B2,NA())`, EXAMPLE), "#VALUE!");
  });

  it("is #NUM! for an outcome that is not 0 or 1, or holds only one of them", () => {
    assert.equal(firstCell(`=LOGIT(A1:A${LAST},B1:B${LAST})`, withCell(EXAMPLE, 0, 0, 2)), "#NUM!");
    assert.equal(firstCell(`=LOGIT(A1:A${LAST},B1:B${LAST})`, withCell(EXAMPLE, 0, 0, 0.5)), "#NUM!");
    const allPassed = EXAMPLE.map(([, hours]) => [1, hours ?? 0]);
    assert.equal(firstCell(`=LOGIT(A1:A${LAST},B1:B${LAST})`, allPassed), "#NUM!");
    assert.equal(firstCell(`=LOGIT.PREDICT(A1:A${LAST},B1:B${LAST})`, allPassed), "#NUM!");
  });

  it("is #NUM! with no more observations than coefficients", () => {
    const rows = [
      [0, 1, 5],
      [1, 2, 3],
      [0, 3, 4],
    ];
    assert.equal(firstCell("=LOGIT(A1:A3,B1:C3)", rows), "#NUM!");
    assert.equal(firstCell("=LOGIT(A1:A2,B1:C2,FALSE)", rows), "#NUM!");
    assert.equal(firstCell("=LOGIT(A1:A3,B1:B3)", rows), "");
  });

  it("drops the constant when const is FALSE, its Df Model one less than the coefficients as statsmodels counts it", () => {
    const table = spilledBeside(`=LOGIT(A1:A${LAST},B1:B${LAST},FALSE)`, EXAMPLE);
    assert.equal(labelled(table, "const").length, 0);
    assert.equal(labelled(table, "Df Model")[1], 0);
    assert.equal(labelled(table, "LLR p-value")[1], "#NUM!");
    assert.equal(labelled(table, "Df Residuals")[1], LAST - 1);
  });

  it("takes names from the first row when has_header is TRUE", () => {
    const table = spilledBeside(`=LOGIT(A1:A${LAST + 1},B1:B${LAST + 1},TRUE,TRUE)`, [["passed", "hours"], ...EXAMPLE]);
    assert.equal(table[0]?.[0], "passed");
    assert.ok(isClose(labelled(table, "hours")[1], 1.5046454283733335));
  });

  it("lays LOGIT.PREDICT out as TREND: a row of new x answers a row, known_x when new_x is left out", () => {
    const row = spilledBeside("=LOGIT.PREDICT(A1:T1,A2:T2,A3:C3)", [PASSED, HOURS, [1, 2, 3, ...PASSED.slice(3).map(() => "")]]);
    assert.equal(row.length, 1);
    assert.ok(isClose(row[0]?.[1], 0.25570318264090997));
    const fitted = spilledBeside(`=LOGIT.PREDICT(A1:A${LAST},B1:B${LAST})`, EXAMPLE);
    assert.equal(fitted.length, LAST);
  });
});

describe("extreme values", () => {
  it("a far x whose probability rounds to 1 adds nothing to the fit", () => {
    const fit = spilledBeside(`=LOGIT(A1:A${LAST},B1:B${LAST})`, EXAMPLE);
    const withFar = spilledBeside(`=LOGIT(A1:A${LAST + 1},B1:B${LAST + 1})`, [...EXAMPLE, [1, 600]]);
    [1, 2].forEach((row) => [1, 2].forEach((column) => assert.ok(isClose(withFar[row]?.[column], Number(fit[row]?.[column])), `${row},${column}`)));
    assert.ok(isClose(labelled(withFar, "Log-Likelihood")[1], Number(labelled(fit, "Log-Likelihood")[1])));
  });

  it("x near the largest number answers the fit of x scaled down, its coefficient and error scaled back", () => {
    const scale = 2 ** 600;
    const scaled = EXAMPLE.map(([passed, hours]) => [passed ?? 0, Number(hours) * scale]);
    const fit = spilledBeside(`=LOGIT(A1:A${LAST},B1:B${LAST})`, EXAMPLE);
    const big = spilledBeside(`=LOGIT(A1:A${LAST},B1:B${LAST})`, scaled);
    assert.ok(isClose(big[2]?.[1], Number(fit[2]?.[1]) / scale) && isClose(big[2]?.[2], Number(fit[2]?.[2]) / scale));
    assert.ok(isClose(big[2]?.[3], Number(fit[2]?.[3])) && isClose(big[1]?.[1], Number(fit[1]?.[1])));
    const predicted = spilledBeside(`=LOGIT.PREDICT(A1:A${LAST},B1:B${LAST},B1:B2)`, scaled);
    const expected = spilledBeside(`=LOGIT.PREDICT(A1:A${LAST},B1:B${LAST},B1:B2)`, EXAMPLE);
    predicted.forEach((row, index) => assert.ok(isClose(row[0], Number(expected[index]?.[0])), String(index)));
  });
});

const withConstant = (...columns: number[][]): number[][] => [columns[0]?.map(() => 1) ?? [], ...columns];

describe("the pure rules", () => {
  it("an outcome is 0s and 1s with both present", () => {
    assert.equal(isBinaryOutcome([0, 1, 1]), true);
    assert.equal(isBinaryOutcome([1, 1]), false);
    assert.equal(isBinaryOutcome([]), false);
    assert.equal(isBinaryOutcome([0, 1, -1]), false);
  });

  it("LL-Null is n·(ȳ ln ȳ + (1 − ȳ) ln(1 − ȳ))", () => {
    assert.ok(isClose(nullLogLikelihood([0, 1]), 2 * Math.log(0.5)));
    assert.ok(isClose(nullLogLikelihood([0, 0, 0, 1]), 3 * Math.log(0.75) + Math.log(0.25)));
  });

  it("outcomes are separated when some w ≠ 0 puts every 1 on one side of xᵀw and every 0 on the other, ties allowed", () => {
    assert.equal(isSeparated([0, 0, 1, 1], withConstant([0, 1, 0, 1], [0, 0, 1, 1]), 1), true);
    assert.equal(isSeparated([0, 1, 0, 1], withConstant([0, 0, 1, 1], [0, 1, 2, 3]), 1), true, "by x2 − 2·x1 only");
    assert.equal(isSeparated([0, 0, 1, 1, 0, 1], withConstant([0, 1, 2, 3, 2, 2], [1, 0, 1, 0, 0, 1]), 1), true, "quasi: a tie at x1 = 2");
    assert.equal(isSeparated([0, 1, 1, 0], withConstant([0, 1, 0, 1], [0, 0, 1, 1]), 1), false, "exclusive or");
    assert.equal(isSeparated([0, 1, 0, 1], withConstant([0, 0, 1, 1], [0, 0, 1, 1]), 1), false, "each x seen with both outcomes");
    assert.throws(() => isSeparated([0, 1], withConstant([0, 0.1]), GRID_STEP), /not a whole number/);
  });

  it("a design whose columns are not independent is separated exactly when a basis of them is", () => {
    assert.equal(isSeparated([0, 0, 1, 1], withConstant([0, 1, 2, 3], [0, 1, 2, 3]), 1), true, "x twice");
    assert.equal(isSeparated([0, 1, 0, 1], withConstant([0, 0, 1, 1], [0, 0, 2, 2]), 1), false, "x and 2x");
    assert.equal(isSeparated([0, 1, 0, 1], withConstant([0, 0, 0, 0]), 1), false, "x never varies");
    assert.equal(isFullRank(withConstant([0, 1, 2], [1, 0, 1]), 1), true);
    assert.equal(isFullRank(withConstant([0, 1, 2], [1, 2, 3]), 1), false, "x2 = x1 + 1");
    assert.equal(isFullRank(withConstant([0, 1, 2], [0, 2, 4], [1, 0, 1]), 1), false, "x2 = 2·x1");
  });
});

// ---------------------------------------------------------------- generated data

const baseSeed = Number(process.env["LOGIT_SEED"] ?? Date.now() % 1_000_000);
const CASES = 40;
const MOST_CASES = 10 * CASES;
const SCORE_TOLERANCE = 1e-8;
const ERROR_TOLERANCE = 1e-7;
// The generated x are whole quarters, so the separation check works in quarters, exactly.
const GRID_STEP = 0.25;

const logistic = (eta: number): number => 1 / (1 + Math.exp(-eta));

interface Generated {
  ys: number[];
  design: number[][];
}

/** n observations of `width` x values in a few steps, each outcome drawn from a logistic model. */
function generated(random: Random, size: number, width: number): Generated {
  const columns = Array.from({ length: width }, () => Array.from({ length: size }, () => Math.round((random() * 8 - 3) * 4) / 4));
  const betas = columns.map(() => random() * 2 - 1);
  const ys = Array.from({ length: size }, (_, row) =>
    random() < logistic(columns.reduce((sum, column, k) => sum + (column[row] ?? 0) * (betas[k] ?? 0), 0.3)) ? 1 : 0,
  );
  return { ys, design: [ys.map(() => 1), ...columns] };
}

const sheetOf = ({ ys, design }: Generated): number[][] => ys.map((y, row) => [y, ...design.slice(1).map((column) => column[row] ?? 0)]);

/** A single x separates the outcomes, perhaps with ties at the boundary, when every 0 lies on one side of every 1. */
function separatedBy(xs: number[], ys: number[]): boolean {
  const zeros = xs.filter((_, row) => ys[row] === 0);
  const ones = xs.filter((_, row) => ys[row] === 1);
  return Math.max(...zeros) <= Math.min(...ones) || Math.max(...ones) <= Math.min(...zeros);
}

function checkFit({ ys, design }: Generated, table: CellValue[][], label: string): void {
  const coefficients = design.map((_, k) => Number(table[k + 1]?.[1]));
  const fitted = ys.map((_, row) => logistic(design.reduce((sum, column, k) => sum + (column[row] ?? 0) * (coefficients[k] ?? 0), 0)));
  const information = design.map((left) =>
    design.map((right) => left.reduce((sum, x, row) => sum + x * (right[row] ?? 0) * (fitted[row] ?? 0) * (1 - (fitted[row] ?? 0)), 0)),
  );
  const whole = determinant(information);
  design.forEach((column, k) => {
    const score = column.reduce((sum, x, row) => sum + x * ((ys[row] ?? 0) - (fitted[row] ?? 0)), 0);
    const scale = column.reduce((sum, x) => sum + Math.abs(x), 0);
    assert.ok(Math.abs(score) <= SCORE_TOLERANCE * scale, `${label} score ${k}: ${score}`);
    const error = Math.sqrt(determinant(minor(information, k, k)) / whole);
    assert.ok(isClose(table[k + 1]?.[2], error, ERROR_TOLERANCE), `${label} se ${k}: ${String(table[k + 1]?.[2])} vs ${error}`);
  });
}

interface Counts {
  separated: number;
  fitted: number;
}

/** One single-x case checked, and counted by kind when its outcomes hold both 0 and 1. */
function checkSingleX(random: Random, index: number, counts: Counts): Counts {
  const data = generated(random, 4 + Math.floor(random() * 20), 1);
  if (!isBinaryOutcome(data.ys)) return counts;
  const table = spilledBeside(`=LOGIT(A1:A${data.ys.length},B1:B${data.ys.length})`, sheetOf(data));
  const separated = separatedBy(data.design[1] ?? [], data.ys);
  assert.equal(table[0]?.[0] === "#NUM!", separated, `case ${index}: ${String(table[0]?.[0])} ${JSON.stringify(sheetOf(data))} ${JSON.stringify(table)}`);
  if (!separated) checkFit(data, table, `case ${index}`);
  return separated ? { ...counts, separated: counts.separated + 1 } : { ...counts, fitted: counts.fitted + 1 };
}

/** CASES cases, then more until both kinds have appeared (a seed's first CASES can all be one kind), at most MOST_CASES. */
function checkedSingleX(random: Random, index = 0, counts: Counts = { separated: 0, fitted: 0 }): Counts {
  const done = index >= MOST_CASES || (index >= CASES && counts.separated > 0 && counts.fitted > 0);
  return done ? counts : checkedSingleX(random, index + 1, checkSingleX(random, index, counts));
}

describe(`generated data (seed ${baseSeed}; rerun with LOGIT_SEED=${baseSeed})`, () => {
  it("a single x: #NUM! exactly when it separates the outcomes, else the score is 0 and the errors the inverse information's", () => {
    const counts = checkedSingleX(seededRandom(baseSeed));
    assert.ok(counts.separated > 0 && counts.fitted > 0, JSON.stringify(counts));
  });

  it("the separation check agrees with the one-x rule on one x that varies (a design of full rank)", () => {
    const random = seededRandom(baseSeed + 2);
    Array.from({ length: CASES }).forEach((_, index) => {
      const data = generated(random, 2 + Math.floor(random() * 20), 1);
      const xs = data.design[1] ?? [];
      if (!isBinaryOutcome(data.ys) || xs.every((x) => x === xs[0])) return;
      assert.equal(isSeparated(data.ys, data.design, GRID_STEP), separatedBy(xs, data.ys), `case ${index}: ${JSON.stringify(sheetOf(data))}`);
    });
  });

  // #NUM! only on separated data or dependent x (checked exactly); a fit's vanishing score shows the data are not separated,
  // since on separated data the score along the separating direction is positive at every finite fit.
  it("two or three x over many rows: #NUM! only when separated (or the x are dependent), else the score is 0, the errors the inverse information's, LOGIT.PREDICT the fitted probability", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: CASES }).forEach((_, index) => {
      const width = 2 + Math.floor(random() * 2);
      const data = generated(random, 60 + Math.floor(random() * 40), width);
      const size = data.ys.length;
      const last = String.fromCharCode("A".charCodeAt(0) + width);
      const rows = sheetOf(data);
      const table = spilledBeside(`=LOGIT(A1:A${size},B1:${last}${size})`, rows);
      if (table[0]?.[0] === "#NUM!") {
        const undecided = isSeparated(data.ys, data.design, GRID_STEP) || !isFullRank(data.design, GRID_STEP);
        assert.ok(undecided, `case ${index}: #NUM! on data that are not separated, with independent x ${JSON.stringify(rows)}`);
        return;
      }
      checkFit(data, table, `case ${index}`);
      const predicted = spilledBeside(`=LOGIT.PREDICT(A1:A${size},B1:${last}${size},B1:${last}1)`, rows)[0]?.[0];
      const eta = data.design.reduce((sum, column, k) => sum + (column[0] ?? 0) * Number(table[k + 1]?.[1]), 0);
      assert.ok(isClose(predicted, logistic(eta), ERROR_TOLERANCE), `case ${index} predict`);
      assert.ok(isClose(labelled(table, "LL-Null")[1], nullLogLikelihood(data.ys)), `case ${index} LL-Null`);
    });
  });
});
