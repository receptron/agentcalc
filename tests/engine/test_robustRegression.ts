// RLM, QUANTREG and QUANTREG.PREDICT, which Excel and Google Sheets do not have. RLM is checked against
// statsmodels' RLM, which runs the same iteration, so coefficients and errors agree to rounding. QUANTREG's
// check loss is pinned to the exact optimum of its linear program (scipy's HiGHS in the fixture, and the
// Solver's simplex here), which statsmodels' iterate stops short of; where that optimum is unique, the
// coefficients are pinned to it and the errors, pseudo R² and predictions to statsmodels' formulas run there
// (fixtures/robust-regression-reference.json, from tests/tools/generate_robust_regression_reference.py).
// Then the argument rules both ways, and generated properties, which print their seed; rerun them with
// ROBUST_REGRESSION_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import { solveLinear } from "../../src/engine/functions/simplex-math.ts";
import { checkLoss } from "../../src/engine/functions/quantreg-math.ts";
import { exactQuantileFit } from "../../src/engine/functions/quantile-vertex-math.ts";
import { withConstantColumn } from "../../src/engine/functions/irls-math.ts";
import { normOf } from "../../src/engine/functions/rlm-norms.ts";
import { isSpreadsheetErrorValue, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";

// The same iteration in another order of floating-point operations.
const SAME_ITERATION = 1e-9;
// A coefficient after a shift of y: the iteration's stopping point moves with rounding.
const SHIFT_TOLERANCE = 1e-6;

interface RlmCase {
  kind: "rlm";
  ys: number[];
  xs: number[][];
  norm: string;
  tuning: number | null;
  settled: boolean;
  params: number[];
  bse: number[];
  scale: number;
  fits: number;
}

interface StatsmodelsFit {
  settled: boolean;
  params: number[];
  objective: number;
}

interface QuantregCase {
  kind: "quantreg";
  ys: number[];
  xs: number[][];
  q: number;
  statsmodels: StatsmodelsFit;
  unique: boolean;
  params: number[];
  bse: (number | null)[];
  prsquared: number;
  bandwidth: number | null;
  sparsity: number | null;
  optimum: number;
  points: number[][];
  alpha: number;
  prediction: (number | null)[][];
}

const field = (value: object, name: string): unknown => Reflect.get(value, name);
const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((cell) => typeof cell === "number");
const isMaybeNumbers = (value: unknown): value is (number | null)[] => Array.isArray(value) && value.every((cell) => cell === null || typeof cell === "number");
const isMatrix = (value: unknown): value is number[][] => Array.isArray(value) && value.every(isNumbers);
const isCommon = (value: unknown, kind: string): value is object =>
  isObject(value) && field(value, "kind") === kind && isNumbers(field(value, "ys")) && isMatrix(field(value, "xs"));
const isStatsmodelsFit = (value: unknown): value is StatsmodelsFit =>
  isObject(value) && typeof field(value, "settled") === "boolean" && isNumbers(field(value, "params")) && typeof field(value, "objective") === "number";

const isRlmCase = (value: unknown): value is RlmCase =>
  isCommon(value, "rlm") &&
  typeof field(value, "settled") === "boolean" &&
  typeof field(value, "norm") === "string" &&
  isNumbers(field(value, "params")) &&
  isNumbers(field(value, "bse"));
const isQuantregCase = (value: unknown): value is QuantregCase =>
  isCommon(value, "quantreg") &&
  typeof field(value, "q") === "number" &&
  isStatsmodelsFit(field(value, "statsmodels")) &&
  typeof field(value, "unique") === "boolean" &&
  isNumbers(field(value, "params")) &&
  isMaybeNumbers(field(value, "bse")) &&
  isMatrix(field(value, "points")) &&
  Array.isArray(field(value, "prediction"));

const FIXTURE = "robust-regression-reference.json";
const rlmCases = referenceCases(FIXTURE, (value): value is RlmCase | QuantregCase => isRlmCase(value) || isQuantregCase(value)).filter(isRlmCase);
const quantregCases = referenceCases(FIXTURE, (value): value is RlmCase | QuantregCase => isRlmCase(value) || isQuantregCase(value)).filter(isQuantregCase);

const LETTER_A = 65;
const columnLetter = (index: number): string => String.fromCodePoint(LETTER_A + index);
const rowsOf = (ys: number[], xs: number[][]): number[][] => ys.map((y, row) => [y, ...(xs[row] ?? [])]);
const ranges = (ys: number[], xs: number[][]): string => `A1:A${ys.length}, B1:${columnLetter(xs[0]?.length ?? 0)}${ys.length}`;

const numberAt = (table: CellValue[][], row: number, col: number): number => {
  const cell = table[row]?.[col];
  assert.equal(typeof cell, "number", `cell ${row},${col} is ${String(cell)}`);
  return typeof cell === "number" ? cell : Number.NaN;
};

const near = (actual: number, expected: number, tolerance: number, label: string): void =>
  assert.ok(Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${label}: ${actual} vs ${expected}`);

/** A reference value, or #DIV/0! where statsmodels answers NaN. */
function expectCell(table: CellValue[][], row: number, col: number, expected: number | null, label: string): void {
  if (expected === null) assert.equal(table[row]?.[col], "#DIV/0!", label);
  else near(numberAt(table, row, col), expected, SAME_ITERATION, label);
}

const coefficients = (table: CellValue[][], count: number): number[] => Array.from({ length: count }, (_, j) => numberAt(table, j + 1, 1));

describe("RLM against statsmodels' RLM", () => {
  rlmCases.forEach((reference, index) => {
    it(`case ${index}: ${reference.norm}, ${reference.ys.length} rows, ${reference.xs[0]?.length} x`, () => {
      const tuning = reference.tuning === null ? "" : `, ${reference.tuning}`;
      const table = spilledBeside(`=RLM(${ranges(reference.ys, reference.xs)}, "${reference.norm}"${tuning})`, rowsOf(reference.ys, reference.xs));
      if (!reference.settled) return assert.equal(table[0]?.[0], "#NUM!");
      const p = reference.params.length;
      assert.deepEqual(table[0], ["", "coef", "std err", "z", "P>|z|", "[0.025", "0.975]"]);
      reference.params.forEach((value, j) => expectCell(table, j + 1, 1, value, `coef ${j}`));
      reference.bse.forEach((value, j) => expectCell(table, j + 1, 2, value, `bse ${j}`));
      expectCell(table, p + 1, 1, reference.scale, "scale");
      assert.deepEqual(
        table.slice(p + 2).map((row) => row.slice(0, 2)),
        [
          ["No. Iterations", reference.fits],
          ["No. Observations", reference.ys.length],
          ["Df Residuals", reference.ys.length - p],
          ["Df Model", p - 1],
        ],
      );
    });
  });
});

/** The least check loss over every coefficient vector: the linear program over β⁺, β⁻, u⁺, u⁻ ≥ 0. */
function exactOptimum(ys: number[], xs: number[][], q: number): number {
  const design = ys.map((_, row) => [1, ...(xs[row] ?? [])]);
  const p = design[0]?.length ?? 0;
  const unit = (row: number, sign: number): number[] => ys.map((_, other) => (other === row ? sign : 0));
  const rows = design.map((x, row) => ({ coefficients: [...x, ...x.map((v) => -v), ...unit(row, 1), ...unit(row, -1)], op: "=" as const, rhs: ys[row] ?? 0 }));
  const objective = [...Array.from({ length: 2 * p }, () => 0), ...ys.map(() => -q), ...ys.map(() => q - 1)];
  const answer = solveLinear({ objective, rows });
  assert.equal(answer.kind, "optimal");
  return answer.kind === "optimal" ? -answer.value : Number.NaN;
}

/** The check loss at the coefficients a QUANTREG table answers. */
function engineObjective(table: CellValue[][], ys: number[], xs: number[][], q: number): number {
  const beta = coefficients(table, (xs[0]?.length ?? 0) + 1);
  return checkLoss(
    ys.map((y, row) => y - [1, ...(xs[row] ?? [])].reduce((sum, x, j) => sum + x * (beta[j] ?? 0), 0)),
    q,
  );
}

describe("QUANTREG against the exact optimum and statsmodels' QuantReg", () => {
  quantregCases.forEach((reference, index) => {
    it(`case ${index}: q ${reference.q}, ${reference.ys.length} rows, ${reference.xs[0]?.length} x`, () => {
      const table = spilledBeside(`=QUANTREG(${ranges(reference.ys, reference.xs)}, ${reference.q})`, rowsOf(reference.ys, reference.xs));
      assert.deepEqual(table[0], ["", "coef", "std err", "t", "P>|t|", "[0.025", "0.975]"]);
      const objective = engineObjective(table, reference.ys, reference.xs, reference.q);
      near(objective, reference.optimum, SAME_ITERATION, "the least check loss");
      assert.ok(objective <= reference.statsmodels.objective * (1 + SAME_ITERATION), "no more than statsmodels' iterate leaves");
      if (!reference.unique) return;
      const p = reference.params.length;
      reference.params.forEach((value, j) => expectCell(table, j + 1, 1, value, `coef ${j}`));
      reference.bse.forEach((value, j) => expectCell(table, j + 1, 2, value, `bse ${j}`));
      [reference.prsquared, reference.bandwidth, reference.sparsity].forEach((value, offset) =>
        expectCell(table, p + 1 + offset, 1, value, `summary ${offset}`),
      );
    });
  });

  quantregCases
    .filter((reference) => reference.ys.length <= 40)
    .slice(0, 4)
    .forEach((reference, index) => {
      it(`the simplex's exact optimum matches scipy's (case ${index})`, () => {
        near(exactOptimum(reference.ys, reference.xs, reference.q), reference.optimum, SAME_ITERATION, "optimum");
      });
    });
});

describe("QUANTREG.PREDICT against statsmodels' get_prediction at the optimum", () => {
  quantregCases
    .filter((reference) => reference.unique)
    .forEach((reference, index) => {
      it(`case ${index}: alpha ${reference.alpha}`, () => {
        const points = reference.points.map((point) => point.join(",")).join(";");
        const formula = `=QUANTREG.PREDICT(${ranges(reference.ys, reference.xs)}, ${reference.q}, {${points}}, ${reference.alpha})`;
        const table = spilledBeside(formula, rowsOf(reference.ys, reference.xs));
        assert.deepEqual(table[0], ["mean", "mean_se", "mean_ci_lower", "mean_ci_upper"]);
        reference.prediction.forEach((row, r) => row.forEach((value, c) => expectCell(table, r + 1, c, value, `point ${r} column ${c}`)));
      });
    });
});

const LINE = [
  [1, 1],
  [2.5, 2],
  [2.9, 3],
  [5.2, 4],
  [4.8, 5],
  [7.1, 6],
  [30, 7],
  [8.2, 8],
];
const beside = (formula: string, rows: readonly (readonly (number | string)[])[] = LINE): CellValue[][] => spilledBeside(formula, rows);
const first = (formula: string, rows?: readonly (readonly (number | string)[])[]): CellValue => beside(formula, rows)[0]?.[0] ?? "";

describe("RLM and QUANTREG arguments", () => {
  it("reads the norm in any case and refuses others", () => {
    assert.deepEqual(beside('=RLM(A1:A8, B1:B8, "HUBER")'), beside("=RLM(A1:A8, B1:B8)"));
    assert.equal(first('=RLM(A1:A8, B1:B8, "cauchy")'), "#VALUE!");
    assert.equal(first("=RLM(A1:A8, B1:B8, 3)"), "#VALUE!");
  });

  it("takes the norm's own constant when tuning is left out, and refuses one at or below 0", () => {
    assert.deepEqual(beside('=RLM(A1:A8, B1:B8, "bisquare", 4.685)'), beside('=RLM(A1:A8, B1:B8, "bisquare")'));
    assert.equal(first("=RLM(A1:A8, B1:B8, , 0)"), "#NUM!");
    assert.equal(first("=RLM(A1:A8, B1:B8, , -1)"), "#NUM!");
    assert.equal(first('=RLM(A1:A8, B1:B8, , "x")'), "#VALUE!");
  });

  it("needs q strictly between 0 and 1", () => {
    ["0", "1", "-0.5", "1.5"].forEach((q) => assert.equal(first(`=QUANTREG(A1:A8, B1:B8, ${q})`), "#NUM!", q));
    assert.equal(first('=QUANTREG(A1:A8, B1:B8, "half")'), "#VALUE!");
    assert.equal(first("=QUANTREG.PREDICT(A1:A8, B1:B8, 1, 3)"), "#NUM!");
  });

  it("names the coefficients from a header row", () => {
    const rows = [["y", "x"], ...LINE];
    const table = beside("=RLM(A1:A9, B1:B9, , , TRUE)", rows);
    assert.deepEqual(
      table.slice(0, 3).map((row) => row[0]),
      ["y", "const", "x"],
    );
    assert.deepEqual(
      beside("=QUANTREG(A1:A9, B1:B9, 0.5, TRUE)", rows)
        .slice(0, 3)
        .map((row) => row[0]),
      ["y", "const", "x"],
    );
  });

  it("reads known_y and known_x as OLS does", () => {
    assert.equal(first("=RLM(A1:A8, B1:B7)"), "#REF!");
    assert.equal(first("=QUANTREG(A1:A8, B1:B8, 0.5)", [...LINE.slice(0, 7), ["", 8]]), "#VALUE!");
    assert.equal(first("=RLM(A1:A8, B1:B8)", [...LINE.slice(0, 7), ["n/a", 8]]), "#VALUE!");
  });

  it("refuses collinear x and too few rows", () => {
    const doubled = LINE.map(([y, x]) => [y ?? 0, x ?? 0, 2 * (x ?? 0)]);
    assert.equal(first("=RLM(A1:A8, B1:C8)", doubled), "#NUM!");
    assert.equal(first("=QUANTREG(A1:A8, B1:C8, 0.5)", doubled), "#NUM!");
    assert.equal(first("=RLM(A1:A1, B1:B1)"), "#NUM!");
  });

  it("answers a perfect fit's coefficients, with #DIV/0! where a statistic divides by its zero scale", () => {
    const exact = [1, 2, 3, 4, 5, 6].map((x) => [3 + 2 * x, x]);
    const robust = beside("=RLM(A1:A6, B1:B6)", exact);
    near(numberAt(robust, 1, 1), 3, SAME_ITERATION, "const");
    near(numberAt(robust, 2, 1), 2, SAME_ITERATION, "slope");
    assert.deepEqual(robust[2]?.slice(2, 5), [0, "#DIV/0!", "#DIV/0!"]);
    assert.equal(robust[3]?.[1], 0);
    const quantile = beside("=QUANTREG(A1:A6, B1:B6, 0.3)", exact);
    near(numberAt(quantile, 2, 1), 2, SHIFT_TOLERANCE, "slope");
    assert.deepEqual(quantile[2]?.slice(2), ["#DIV/0!", "#DIV/0!", "#DIV/0!", "#DIV/0!", "#DIV/0!"]);
  });

  it("refuses an alpha outside (0, 1) in QUANTREG.PREDICT and lays out new_x as OLS.PREDICT does", () => {
    assert.equal(first("=QUANTREG.PREDICT(A1:A8, B1:B8, 0.5, 3, 0)"), "#NUM!");
    assert.equal(first("=QUANTREG.PREDICT(A1:A8, B1:B8, 0.5, 3, 1)"), "#NUM!");
    assert.equal(beside("=QUANTREG.PREDICT(A1:A8, B1:B8, 0.5)").length, LINE.length + 1);
    assert.equal(beside("=QUANTREG.PREDICT(A1:A8, B1:B8, 0.5, {1;2;3})").length, 4);
  });
});

const FITS: ((data: string) => string)[] = [(data) => `=RLM(${data})`, (data) => `=RLM(${data}, "bisquare")`, (data) => `=QUANTREG(${data}, 0.7)`];

const ones = (ys: number[]): { ys: number[]; design: number[][] } => ({ ys, design: [ys.map(() => 1)] });

describe("the exact quantile search", () => {
  it("finds a sample quantile over the constant alone, from any start", () => {
    const ys = [7, 1, 5, 3, 9];
    [[0], [1e6], [-1e6]].forEach((start) => assert.deepEqual(exactQuantileFit(ones(ys), 0.5, start), { beta: [5], residuals: [2, -4, 0, -2, 4] }));
    const low = exactQuantileFit(ones(ys), 0.2, [0]);
    const value = isSpreadsheetErrorValue(low) ? Number.NaN : (low.beta[0] ?? Number.NaN);
    assert.ok(value >= 1 && value <= 3, `${value}`);
  });

  it("leaves a vertex where more observations lie on the fit than coefficients", () => {
    const ys = [10, -4, 4, -11, 0, 2, -8];
    const xs = [-1, -2, 4, -5, 1, 2, 1].map((x) => [x]);
    const answer = exactQuantileFit(withConstantColumn(ys, [xs.map(([x = 0]) => x)]), 0.75, [-4 / 3, 4 / 3]);
    assert.ok(!isSpreadsheetErrorValue(answer));
    if (!isSpreadsheetErrorValue(answer)) answer.beta.forEach((value, j) => near(value, [-1, 1.5][j] ?? 0, SAME_ITERATION, `beta ${j}`));
  });

  it("interpolates as many rows as coefficients, and fits identical y exactly", () => {
    assert.deepEqual(exactQuantileFit(withConstantColumn([3, 5], [[1, 2]]), 0.3, [0, 0]), { beta: [1, 2], residuals: [0, 0] });
    const flat = exactQuantileFit(withConstantColumn([4, 4, 4, 4], [[1, 2, 3, 4]]), 0.8, [0, 0]);
    assert.ok(!isSpreadsheetErrorValue(flat));
    if (!isSpreadsheetErrorValue(flat)) flat.beta.forEach((value, j) => near(value, j === 0 ? 4 : 0, SAME_ITERATION, `beta ${j}`));
  });

  it("refuses a design without as many independent rows as coefficients", () => {
    assert.equal(exactQuantileFit(withConstantColumn([1, 2, 3], [[2, 2, 2]]), 0.5, [0, 0]), NUM_ERROR);
    assert.equal(exactQuantileFit(withConstantColumn([1], [[2]]), 0.5, [0, 0]), NUM_ERROR);
  });
});

describe("the robust norms", () => {
  it("weigh as psi over z, and Tukey's biweight drops what lies past c", () => {
    const huber = normOf("huber", 1.345);
    const biweight = normOf("bisquare", 4.685);
    [-3, -1, 0.5, 2, 10].forEach((z) => {
      if (z !== 0) near(huber.weight(z), huber.psi(z) / z, SAME_ITERATION, `huber ${z}`);
      if (z !== 0) near(biweight.weight(z), biweight.psi(z) / z, SAME_ITERATION, `biweight ${z}`);
    });
    assert.deepEqual([biweight.weight(5), biweight.psi(-5), biweight.psiDerivative(5), biweight.rho(5)], [0, 0, 0, 4.685 ** 2 / 6]);
    assert.deepEqual([huber.weight(0), huber.psiDerivative(2), huber.rho(2)], [1, 0, 2 * 1.345 - 1.345 ** 2 / 2]);
  });
});

const baseSeed = Number(process.env["ROBUST_REGRESSION_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 12;

/** Heavy-tailed data over one or two x columns, rounded to keep the cells short. */
function generated(random: Random): { ys: number[]; xs: number[][] } {
  const n = 10 + Math.floor(random() * 25);
  const k = 1 + Math.floor(random() * 2);
  const xs = Array.from({ length: n }, () => Array.from({ length: k }, () => Math.round((random() - 0.5) * 2000) / 100));
  const ys = xs.map((row) => Math.round((row.reduce((sum, x) => sum + x, 1) + (random() - 0.5) / (random() + 0.05)) * 100) / 100);
  return { ys, xs };
}

/** Small whole numbers, so many observations tie: several lie on one fit, and rows repeat. */
function tied(random: Random): { ys: number[]; xs: number[][] } {
  const n = 6 + Math.floor(random() * 14);
  const k = 1 + Math.floor(random() * 2);
  const whole = (range: number): number => Math.floor(random() * (2 * range + 1)) - range;
  const xs = Array.from({ length: n }, () => Array.from({ length: k }, () => whole(3)));
  return { ys: xs.map(() => whole(12)), xs };
}

describe(`generated data (seed ${baseSeed}; rerun with ROBUST_REGRESSION_SEED=${baseSeed})`, () => {
  it("shifting y by a multiple of each x shifts each coefficient by it", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: TRIALS }).forEach(() => {
      const { ys, xs } = generated(random);
      const shift = xs[0]?.map(() => Math.round((random() - 0.5) * 8)) ?? [];
      const shifted = ys.map((y, row) => y + (xs[row] ?? []).reduce((sum, x, j) => sum + x * (shift[j] ?? 0), 0));
      FITS.forEach((fit) => {
        const [before = [], after = []] = [ys, shifted].map((values) => beside(fit(ranges(values, xs)), rowsOf(values, xs)));
        if (typeof before[1]?.[1] !== "number") return;
        const count = (xs[0]?.length ?? 0) + 1;
        const [b, a] = [coefficients(before, count), coefficients(after, count)];
        a.forEach((value, j) => near(value, (b[j] ?? 0) + (j === 0 ? 0 : (shift[j - 1] ?? 0)), SHIFT_TOLERANCE, `${fit("…")} coefficient ${j}`));
      });
    });
  });

  it("QUANTREG reaches the least check loss, ties included", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: 2 * TRIALS }).forEach((_, trial) => {
      const { ys, xs } = trial % 2 === 0 ? generated(random) : tied(random);
      const q = Math.round((0.1 + random() * 0.8) * 100) / 100;
      const table = beside(`=QUANTREG(${ranges(ys, xs)}, ${q})`, rowsOf(ys, xs));
      if (typeof table[1]?.[1] !== "number") return;
      const optimum = exactOptimum(ys, xs, q);
      const objective = engineObjective(table, ys, xs, q);
      near(objective, optimum, SAME_ITERATION, "the least check loss");
    });
  });
});
