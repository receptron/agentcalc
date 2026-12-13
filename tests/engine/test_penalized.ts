// RIDGE, LASSO, ELASTICNET, ELASTICNET.PATH and ELASTICNET.CV, which Excel and Google Sheets do not have.
// Checked against scikit-learn and statsmodels (fixtures/penalized-reference.json, from
// tests/tools/generate_penalized_reference.py). The objective at the answer is pinned tightly, never above the
// libraries'; the coefficients to a stated tolerance, and only where the optimum is unique. Then the argument
// rules both ways, and generated properties, which print their seed; rerun them with PENALIZED_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine, type SheetData } from "../../src/engine/index.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import { centred, descend, ridgeWeights } from "../../src/engine/functions/penalized-regression-math.ts";
import { alphaGrid, foldsOf, pathFits } from "../../src/engine/functions/elastic-net-path-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";

// Ridge is closed form on both sides.
const RIDGE_TOLERANCE = 1e-9;
// Both descents stop at a duality gap of 1e-12 of y's spread; a coefficient is then this close.
const COEFFICIENT_TOLERANCE = 1e-7;
// The objective at the engine's answer is no more than this share above the library's.
const OBJECTIVE_SLACK = 1e-10;

type Matrix = number[][];
type Kind = "ridge" | "lasso" | "enet";
const KINDS: Kind[] = ["ridge", "lasso", "enet"];

interface FitCase {
  kind: Kind;
  x: Matrix;
  y: number[];
  alpha: number;
  l1Ratio: number | null;
  standardize: boolean;
  intercept: number;
  coefficients: number[];
  r2: number;
  objective: number;
  statsmodelsWeights: number[];
  scales: number[];
  unique: boolean;
}

interface PathCase {
  kind: "path";
  x: Matrix;
  y: number[];
  l1Ratio: number;
  count: number;
  rows: Matrix;
}

interface CvCase {
  kind: "cv";
  x: Matrix;
  y: number[];
  l1Ratio: number;
  folds: number;
  seed: number;
  alpha: number;
  alphas: number[];
  meanErrors: number[];
}

type AnyCase = FitCase | PathCase | CvCase;

const field = (value: object, name: string): unknown => Reflect.get(value, name);
const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((cell) => typeof cell === "number");
const isMatrix = (value: unknown): value is Matrix => Array.isArray(value) && value.every(isNumbers);
const numbers = (value: object, names: readonly string[]): boolean => names.every((name) => typeof field(value, name) === "number");
const isKind = (value: unknown): value is Kind => value === "ridge" || value === "lasso" || value === "enet";

const isFitCase = (value: unknown): value is FitCase =>
  isObject(value) &&
  isKind(field(value, "kind")) &&
  isMatrix(field(value, "x")) &&
  ["y", "coefficients", "statsmodelsWeights", "scales"].every((name) => isNumbers(field(value, name))) &&
  numbers(value, ["alpha", "intercept", "r2", "objective"]) &&
  (field(value, "l1Ratio") === null || typeof field(value, "l1Ratio") === "number") &&
  typeof field(value, "standardize") === "boolean" &&
  typeof field(value, "unique") === "boolean";
const isPathCase = (value: unknown): value is PathCase =>
  isObject(value) && field(value, "kind") === "path" && matrixAndY(value) && numbers(value, ["l1Ratio", "count"]) && isMatrix(field(value, "rows"));
const isCvCase = (value: unknown): value is CvCase =>
  isObject(value) &&
  field(value, "kind") === "cv" &&
  matrixAndY(value) &&
  numbers(value, ["l1Ratio", "folds", "seed", "alpha"]) &&
  ["alphas", "meanErrors"].every((name) => isNumbers(field(value, name)));
function matrixAndY(value: object): boolean {
  return isMatrix(field(value, "x")) && isNumbers(field(value, "y"));
}

const allCases = referenceCases("penalized-reference.json", (value: unknown): value is AnyCase => isFitCase(value) || isPathCase(value) || isCvCase(value));
const fitCases = allCases.filter(isFitCase);

const COLUMN_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
type Cells = readonly (readonly StoredCellValue[])[];
const sheetOf = (name: string, rows: Cells): SheetData => ({ name, data: rows.map((row) => row.map((v) => ({ v }))) });
const rangeOn = (sheet: string, rows: Cells): string => `${sheet}!A1:${COLUMN_LETTERS.charAt((rows[0]?.length ?? 1) - 1)}${rows.length}`;

/** What `formula` spills from F!A1, with y on sheet Y and x on sheet X. */
function spillOf(formula: string, y: Cells, x: Cells): CellValue[][] {
  return new SpreadsheetEngine().calculateWorkbook([sheetOf("Y", y), sheetOf("X", x), sheetOf("F", [[formula]])]).at(-1)?.data ?? [];
}

const yColumn = (ys: readonly number[]): number[][] => ys.map((y) => [y]);
const ranges = (y: readonly number[], x: Matrix): string => `${rangeOn("Y", yColumn(y))}, ${rangeOn("X", x)}`;
const valueOf = (formula: string, y: Cells, x: Cells): CellValue => spillOf(formula, y, x)[0]?.[0] ?? "";

const close = (actual: CellValue, expected: number, tolerance: number): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected));

const formulaOf = ({ kind, x, y, alpha, l1Ratio, standardize }: FitCase): string => {
  const flag = standardize ? "TRUE" : "FALSE";
  if (kind === "ridge") return `=RIDGE(${ranges(y, x)}, ${alpha}, ${flag})`;
  return kind === "lasso" ? `=LASSO(${ranges(y, x)}, ${alpha}, ${flag})` : `=ELASTICNET(${ranges(y, x)}, ${alpha}, ${l1Ratio ?? 0}, ${flag})`;
};

/** The case's objective at `coefficients` (at the data's scale): the libraries' scale for its kind. */
function objectiveAt({ kind, x, y, alpha, l1Ratio, scales }: FitCase, coefficients: readonly number[]): number {
  const means = (x[0] ?? []).map((_, j) => x.reduce((sum, row) => sum + (row[j] ?? 0), 0) / x.length);
  const yMean = y.reduce((sum, value) => sum + value, 0) / y.length;
  const residuals = x.map((row, r) => (y[r] ?? 0) - yMean - row.reduce((sum, value, j) => sum + (value - (means[j] ?? 0)) * (coefficients[j] ?? 0), 0));
  const rss = residuals.reduce((sum, value) => sum + value * value, 0);
  const weights = coefficients.map((coefficient, j) => coefficient * (scales[j] ?? 1));
  const squares = weights.reduce((sum, weight) => sum + weight * weight, 0);
  if (kind === "ridge") return rss + alpha * squares;
  const ratio = l1Ratio ?? 1;
  return rss / (2 * y.length) + alpha * ratio * weights.reduce((sum, weight) => sum + Math.abs(weight), 0) + (alpha * (1 - ratio) * squares) / 2;
}

const numbersIn = (table: CellValue[][], rows: readonly number[]): number[] =>
  rows.map((row) => (typeof table[row]?.[1] === "number" ? Number(table[row]?.[1]) : Number.NaN));

describe("RIDGE, LASSO and ELASTICNET against scikit-learn and statsmodels", () => {
  it("never answers an objective above scikit-learn's or statsmodels' at their optimum", () => {
    fitCases.forEach((reference) => {
      const table = spillOf(formulaOf(reference), yColumn(reference.y), reference.x);
      const coefficients = numbersIn(
        table,
        reference.coefficients.map((_, j) => j + 1),
      );
      const engine = objectiveAt(reference, coefficients);
      const statsmodels = objectiveAt(
        reference,
        reference.statsmodelsWeights.map((weight, j) => weight / (reference.scales[j] ?? 1)),
      );
      [reference.objective, statsmodels].forEach((library) =>
        assert.ok(engine <= library * (1 + OBJECTIVE_SLACK), `${formulaOf(reference)}: ${engine} vs ${library}`),
      );
    });
  });

  it("answers the constant, the coefficients and R² where the optimum is unique", () => {
    fitCases
      .filter(({ unique }) => unique)
      .forEach((reference) => {
        const table = spillOf(formulaOf(reference), yColumn(reference.y), reference.x);
        const tolerance = reference.kind === "ridge" ? RIDGE_TOLERANCE : COEFFICIENT_TOLERANCE;
        const expected = [reference.intercept, ...reference.coefficients, reference.r2];
        numbersIn(
          table,
          expected.map((_, row) => row),
        ).forEach((value, row) => assert.ok(close(value, expected[row] ?? 0, tolerance), `${formulaOf(reference)} row ${row}`));
        assert.equal(table.at(-1)?.[1], reference.coefficients.filter((coefficient) => coefficient !== 0).length);
      });
  });

  it("answers ridge as statsmodels' fit_regularized at alpha / n with L1_wt 0", () => {
    fitCases
      .filter(({ kind }) => kind === "ridge")
      .forEach((reference) => {
        const table = spillOf(formulaOf(reference), yColumn(reference.y), reference.x);
        reference.statsmodelsWeights.forEach((weight, j) => assert.ok(close(table[j + 1]?.[1] ?? "", weight / (reference.scales[j] ?? 1), RIDGE_TOLERANCE)));
      });
  });

  it("covers each kind standardized and not, a constant column and more columns than rows", () => {
    KINDS.forEach((kind) => {
      assert.ok(fitCases.some((c) => c.kind === kind && c.standardize) && fitCases.some((c) => c.kind === kind && !c.standardize), kind);
    });
    assert.ok(fitCases.some(({ x, standardize }) => standardize && (x[0] ?? []).some((_, j) => x.every((row) => row[j] === x[0]?.[j]))));
    assert.ok(fitCases.some(({ unique }) => !unique));
  });
});

describe("ELASTICNET.PATH and ELASTICNET.CV against scikit-learn", () => {
  it("answers each alpha of the grid and the fit there", () => {
    allCases.filter(isPathCase).forEach(({ x, y, l1Ratio, count, rows }) => {
      const table = spillOf(`=ELASTICNET.PATH(${ranges(y, x)}, ${l1Ratio}, ${count})`, yColumn(y), x);
      assert.deepEqual(table[0], ["alpha", "const", ...(x[0] ?? []).map((_, j) => `x${j + 1}`)]);
      rows.forEach((row, r) => row.forEach((value, c) => assert.ok(close(table[r + 1]?.[c] ?? "", value, COEFFICIENT_TOLERANCE), `row ${r} col ${c}`)));
      assert.equal(table.length, rows.length + 1);
    });
  });

  it("chooses ElasticNetCV's alpha with KFold(shuffle=True, random_state=seed)", () => {
    allCases.filter(isCvCase).forEach(({ x, y, l1Ratio, folds, seed, alpha }) => {
      assert.ok(close(valueOf(`=ELASTICNET.CV(${ranges(y, x)}, ${l1Ratio}, ${folds}, ${seed})`, yColumn(y), x), alpha, RIDGE_TOLERANCE));
    });
  });
});

const Y = [3, 5, 4, 8, 9, 12, 11, 15];
const X: Matrix = [
  [1, 2],
  [2, 1],
  [3, 4],
  [4, 3],
  [5, 6],
  [6, 5],
  [7, 8],
  [8, 9],
];
const R = `Y!A1:A8, X!A1:B8`;
const YC = yColumn(Y);

describe("argument rules", () => {
  it("answers OLS's coefficients at alpha 0", () => {
    const linest = spillOf(`=LINEST(Y!A1:A8, X!A1:B8)`, YC, X)[0] ?? [];
    ["RIDGE", "LASSO"].forEach((name) => {
      const table = spillOf(`=${name}(${R}, 0)`, YC, X);
      assert.ok(
        close(table[0]?.[1] ?? "", Number(linest[2]), RIDGE_TOLERANCE) &&
          close(table[1]?.[1] ?? "", Number(linest[1]), RIDGE_TOLERANCE) &&
          close(table[2]?.[1] ?? "", Number(linest[0]), RIDGE_TOLERANCE),
        name,
      );
    });
    assert.deepEqual(spillOf(`=ELASTICNET(${R}, 0, 0.5)`, YC, X), spillOf(`=RIDGE(${R}, 0)`, YC, X));
  });

  it("lays out const, each x, R-squared and Non-zero, names from the header", () => {
    assert.deepEqual(
      spillOf(`=LASSO(${R}, 0.5)`, YC, X).map((row) => row[0]),
      ["const", "x1", "x2", "R-squared", "Non-zero"],
    );
    const headed = spillOf("=RIDGE(Y!A1:A9, X!A1:B9, 1, FALSE, TRUE)", [["sales"], ...YC], [["price", "ads"], ...X]);
    assert.deepEqual(
      headed.map((row) => row[0]),
      ["const", "price", "ads", "R-squared", "Non-zero"],
    );
  });

  it("answers LASSO as ELASTICNET with l1_ratio 1, and ELASTICNET with l1_ratio 0 as RIDGE with n·alpha", () => {
    assert.deepEqual(spillOf(`=LASSO(${R}, 0.3, TRUE)`, YC, X), spillOf(`=ELASTICNET(${R}, 0.3, 1, TRUE)`, YC, X));
    const ridge = spillOf(`=RIDGE(${R}, ${0.3 * Y.length})`, YC, X);
    spillOf(`=ELASTICNET(${R}, 0.3, 0)`, YC, X).forEach((row, r) => assert.ok(close(row[1] ?? "", Number(ridge[r]?.[1]), RIDGE_TOLERANCE), `row ${r}`));
  });

  it("reports a constant column as 0 under standardize", () => {
    const withConstant = X.map((row) => [...row, 7]);
    const table = spillOf("=ELASTICNET(Y!A1:A8, X!A1:C8, 0.1, 0.5, TRUE)", YC, withConstant);
    assert.equal(table[3]?.[1], 0);
    assert.equal(spillOf("=RIDGE(Y!A1:A8, X!A1:C8, 1, TRUE)", YC, withConstant)[3]?.[1], 0);
  });

  it("answers #NUM! for alpha below 0 and l1_ratio outside 0 to 1", () => {
    assert.equal(valueOf(`=RIDGE(${R}, -1)`, YC, X), "#NUM!");
    assert.equal(valueOf(`=LASSO(${R}, -0.1)`, YC, X), "#NUM!");
    assert.equal(valueOf(`=ELASTICNET(${R}, 1, 1.5)`, YC, X), "#NUM!");
    assert.equal(valueOf(`=ELASTICNET(${R}, 1, -0.5)`, YC, X), "#NUM!");
  });
});

describe("argument rules", () => {
  it("reads y and x as OLS does: a cell that is not a number #VALUE!, an x of another shape #REF!, a header with no data #NUM!", () => {
    assert.equal(
      valueOf(
        "=RIDGE(Y!A1:A8, X!A1:B8, 1)",
        YC,
        X.map((row, r) => (r === 2 ? ["x", 4] : row)),
      ),
      "#VALUE!",
    );
    assert.equal(valueOf("=RIDGE(Y!A1:A8, X!A1:B7, 1)", YC, X), "#REF!");
    assert.equal(valueOf(`=RIDGE(${R}, "a")`, YC, X), "#VALUE!");
    ["=RIDGE(Y!A1:A1, X!A1:B1, 1, FALSE, TRUE)", "=LASSO(Y!A1:A1, X!A1:B1, 1, TRUE, TRUE)", "=ELASTICNET(Y!A1:A1, X!A1:B1, 0, 0.5, FALSE, TRUE)"].forEach(
      (formula) => assert.equal(valueOf(formula, [["y"]], [["a", "b"]]), "#NUM!", formula),
    );
  });

  it("refuses a grid without an L1 share, n_alphas below 1 or past the bound, and folds outside 2 to the rows", () => {
    assert.equal(valueOf(`=ELASTICNET.PATH(${R}, 0)`, YC, X), "#NUM!");
    assert.equal(valueOf(`=ELASTICNET.PATH(${R}, 1, 0)`, YC, X), "#NUM!");
    assert.equal(valueOf(`=ELASTICNET.PATH(${R}, 1, 10001)`, YC, X), "#NUM!");
    assert.equal(valueOf(`=ELASTICNET.CV(${R}, 0)`, YC, X), "#NUM!");
    assert.equal(valueOf(`=ELASTICNET.CV(${R}, 1, 1)`, YC, X), "#NUM!");
    assert.equal(valueOf(`=ELASTICNET.CV(${R}, 1, 9)`, YC, X), "#NUM!");
    assert.equal(valueOf(`=ELASTICNET.CV(${R}, 1, 4, -1)`, YC, X), "#NUM!");
  });

  it("answers ELASTICNET.CV with no folds or seed as 5 folds and seed 0, and a path of 100 rows by default", () => {
    assert.equal(valueOf(`=ELASTICNET.CV(${R}, 1)`, YC, X), valueOf(`=ELASTICNET.CV(${R}, 1, 5, 0)`, YC, X));
    assert.equal(spillOf(`=ELASTICNET.PATH(${R}, 1)`, YC, X).length, 101);
  });
});

const baseSeed = Number(process.env["PENALIZED_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 30;
const KKT_TOLERANCE = 1e-6;

const randomData = (random: Random, rows: number, columns: number): { ys: number[]; columns: Matrix; byRows: boolean } => {
  const xs = Array.from({ length: columns }, () => Array.from({ length: rows }, () => (random() - 0.5) * 10));
  return { ys: Array.from({ length: rows }, (_, r) => xs.reduce((sum, column) => sum + (column[r] ?? 0), 0) + random() * 4), columns: xs, byRows: false };
};
const size = (random: Random, least: number, most: number): number => least + Math.floor(random() * (most - least + 1));
const dotOf = (left: readonly number[], right: readonly number[]): number => left.reduce((sum, value, index) => sum + value * (right[index] ?? 0), 0);

describe(`generated data (seed ${baseSeed}; rerun with PENALIZED_SEED=${baseSeed})`, () => {
  it("meets the elastic net's optimality conditions at each answer", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const prepared = centred(randomData(random, size(random, 3, 30), size(random, 1, 8)), random() < 0.5);
      const [alpha, ratio, rows] = [random() * 2 + 0.01, random() * 0.9 + 0.1, prepared.ys.length];
      const weights = descend(
        prepared,
        { l1: alpha * ratio * rows, l2: alpha * (1 - ratio) * rows },
        prepared.columns.map(() => 0),
      );
      if (isSpreadsheetErrorValue(weights)) throw new Error("did not settle");
      const residual = prepared.ys.map((y, r) => y - prepared.columns.reduce((sum, column, j) => sum + (column[r] ?? 0) * (weights[j] ?? 0), 0));
      const scale = Math.max(1, dotOf(prepared.ys, prepared.ys) / rows);
      prepared.columns.forEach((column, j) => {
        const gradient = dotOf(column, residual) / rows - alpha * (1 - ratio) * (weights[j] ?? 0);
        const w = weights[j] ?? 0;
        if (w === 0) assert.ok(Math.abs(gradient) <= alpha * ratio + KKT_TOLERANCE * scale);
        else assert.ok(Math.abs(gradient - alpha * ratio * Math.sign(w)) <= KKT_TOLERANCE * scale);
      });
    });
  });

  it("shrinks the ridge coefficients as alpha grows", () => {
    forTrials(baseSeed + 1, TRIALS, (random) => {
      const prepared = centred(randomData(random, size(random, 3, 30), size(random, 1, 6)), false);
      const [small, large] = [random() + 0.01, random() * 100 + 2];
      const [a, b] = [ridgeWeights(prepared, small), ridgeWeights(prepared, large)];
      if (isSpreadsheetErrorValue(a) || isSpreadsheetErrorValue(b)) throw new Error("singular");
      assert.ok(dotOf(b, b) <= dotOf(a, a) * (1 + 1e-12));
    });
  });

  it("starts the path at all coefficients 0, and cuts the rows into folds that cover them once", () => {
    forTrials(baseSeed + 2, TRIALS, (random) => {
      const data = randomData(random, size(random, 4, 30), size(random, 1, 5));
      const prepared = centred(data, false);
      const ratio = random() * 0.9 + 0.1;
      const alphas = alphaGrid(prepared, ratio, size(random, 1, 20));
      const fits = pathFits(prepared, ratio, alphas);
      if (isSpreadsheetErrorValue(fits)) throw new Error("did not settle");
      assert.ok((fits[0]?.coefficients ?? []).every((coefficient) => Math.abs(coefficient) < 1e-9));
      const folds = foldsOf(data.ys.length, size(random, 2, data.ys.length), size(random, 0, 1000));
      assert.deepEqual(
        folds.flat().toSorted((left, right) => left - right),
        data.ys.map((_, row) => row),
      );
      assert.ok(Math.max(...folds.map((fold) => fold.length)) - Math.min(...folds.map((fold) => fold.length)) <= 1);
    });
  });
});
