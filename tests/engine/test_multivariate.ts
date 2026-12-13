// PCA and FACTOR.ANALYSIS, which Excel and Google Sheets do not have. Checked against scikit-learn's PCA and
// statsmodels' principal-axis Factor and rotations (fixtures/multivariate-reference.json, from
// tests/tools/generate_multivariate_reference.py). Eigenvalues and communalities, the objectives, are pinned
// tightly; loadings and scores up to a sign per column and to the stated tolerances. Then the argument rules
// both ways, and generated properties, which print their seed; rerun them with MULTIVARIATE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import { hasSettled, varimax, varimaxObjective } from "../../src/engine/functions/factor-rotation-math.ts";
import { components, dispersionMatrix, centredData, scoreRows, summaryTable } from "../../src/engine/functions/pca-math.ts";
import { alignedRows, completeRows } from "../../src/engine/functions/completeRows.ts";
import { isSpreadsheetErrorValue, NA_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";

// Eigenvalues: both sides decompose the same matrix by different methods.
const EIGEN_TOLERANCE = 1e-9;
// Vectors and scores: an eigenvector moves by rounding over the gap to its neighbours.
const VECTOR_TOLERANCE = 1e-7;
// A component whose eigenvalue is this small a share of the largest has no defined direction.
const NULL_SHARE = 1e-8;
// Principal axes stop when the communalities move less than statsmodels' tolerance, on both sides.
const FACTOR_TOLERANCE = 1e-6;
// statsmodels' default varimax stops at a gradient norm of 1e-5, and promax is built on it.
const ROTATION_TOLERANCE = 1e-4;

type Grid = (number | string)[][];

interface PcaCase {
  kind: "pca";
  cells: Grid;
  kept: number[];
  standardize: boolean;
  count: number | null;
  eigenvalues: number[];
  ratios: number[];
  components: number[][];
  scores: number[][];
  statsmodelsRatios: number[];
  statsmodelsLoadings: number[][];
}

interface FactorCase {
  kind: "factor";
  cells: number[][];
  factors: number;
  unrotated: number[][];
  communality: number[];
  varimax: number[][];
  varimaxDefault: number[][];
  varimaxObjective: number;
  promax: number[][];
}

const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((cell) => typeof cell === "number");
const isMatrix = (value: unknown): value is number[][] => Array.isArray(value) && value.every(isNumbers);
const isGrid = (value: unknown): value is Grid =>
  Array.isArray(value) && value.every((row) => Array.isArray(row) && row.every((cell) => typeof cell === "number" || typeof cell === "string"));
const field = (value: object, name: string): unknown => Reflect.get(value, name);

const isPcaCase = (value: unknown): value is PcaCase =>
  isObject(value) &&
  field(value, "kind") === "pca" &&
  isGrid(field(value, "cells")) &&
  isNumbers(field(value, "kept")) &&
  typeof field(value, "standardize") === "boolean" &&
  (field(value, "count") === null || typeof field(value, "count") === "number") &&
  ["eigenvalues", "ratios", "statsmodelsRatios"].every((name) => isNumbers(field(value, name))) &&
  ["components", "scores", "statsmodelsLoadings"].every((name) => isMatrix(field(value, name)));

const isFactorCase = (value: unknown): value is FactorCase =>
  isObject(value) &&
  field(value, "kind") === "factor" &&
  typeof field(value, "factors") === "number" &&
  typeof field(value, "varimaxObjective") === "number" &&
  isNumbers(field(value, "communality")) &&
  ["cells", "unrotated", "varimax", "varimaxDefault", "promax"].every((name) => isMatrix(field(value, name)));

const isAnyCase = (value: unknown): value is PcaCase | FactorCase => isPcaCase(value) || isFactorCase(value);
const allCases = referenceCases("multivariate-reference.json", isAnyCase);
const pcaCases = allCases.filter(isPcaCase);
const factorCases = allCases.filter(isFactorCase);

const COLUMN_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const columnLetter = (index: number): string => COLUMN_LETTERS.charAt(index);
const rangeOf = (cells: readonly (readonly unknown[])[]): string => `A1:${columnLetter((cells[0]?.length ?? 1) - 1)}${cells.length}`;

const numberAt = (table: CellValue[][], row: number, col: number): number => {
  const value = table[row]?.[col];
  assert.equal(typeof value, "number", `cell ${row},${col}: ${String(value)}`);
  return typeof value === "number" ? value : Number.NaN;
};

const columnOf = (matrix: readonly (readonly number[])[], col: number): number[] => matrix.map((row) => row[col] ?? Number.NaN);

/** Whether `actual` equals `expected` or its negation, entry by entry within `tolerance` (scaled by `scale`). */
function sameUpToSign(actual: readonly number[], expected: readonly number[], tolerance: number, scale = 1): boolean {
  const within = (sign: number): boolean => actual.every((value, index) => Math.abs(value - sign * (expected[index] ?? Number.NaN)) <= tolerance * scale);
  return within(1) || within(-1);
}

const largest = (values: readonly number[]): number => values.reduce((most, value) => Math.max(most, Math.abs(value)), 0);

/** The column's entry of largest magnitude, the first of those tying, is positive. */
const leadsPositive = (column: readonly number[]): boolean => (column.find((value) => Math.abs(value) >= largest(column) * (1 - 1e-12)) ?? 0) > 0;

/** The first `height` rows `formula` spills beside `rows`, blank rows kept (spilledBeside drops them). */
function spilledRows(formula: string, rows: readonly (readonly (number | string | boolean)[])[], height: number): CellValue[][] {
  const width = rows[0]?.length ?? 0;
  const data = rows.map((row, r) => [...row, "", r === 0 ? formula : ""].map((v) => ({ v })));
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  return (sheet?.data ?? []).slice(0, height).map((row) => row.slice(width + 1));
}

const pcaFormula = ({ cells, count, standardize }: PcaCase, part: string): string =>
  `=PCA(${rangeOf(cells)}, ${count ?? ""}, ${standardize ? "TRUE" : "FALSE"}, "${part}")`;

function expectSummary(reference: PcaCase): void {
  const table = spilledBeside(pcaFormula(reference, "summary"), reference.cells);
  const top = reference.eigenvalues[0] ?? 1;
  assert.deepEqual(table[0], ["component", "eigenvalue", "variance ratio", "cumulative ratio"]);
  reference.eigenvalues.forEach((expected, index) => {
    assert.equal(table[index + 1]?.[0], `PC${index + 1}`);
    assert.ok(Math.abs(numberAt(table, index + 1, 1) - expected) <= EIGEN_TOLERANCE * top, `eigenvalue ${index}`);
    assert.ok(Math.abs(numberAt(table, index + 1, 2) - (reference.ratios[index] ?? 0)) <= EIGEN_TOLERANCE, `ratio ${index}`);
    assert.ok(Math.abs(numberAt(table, index + 1, 2) - (reference.statsmodelsRatios[index] ?? 0)) <= EIGEN_TOLERANCE, `statsmodels ratio ${index}`);
  });
  assert.equal(table.length, reference.eigenvalues.length + 1);
}

/** The indices of the components with a defined direction. */
const definedComponents = ({ eigenvalues }: PcaCase): number[] =>
  eigenvalues.flatMap((value, index) => (value > NULL_SHARE * (eigenvalues[0] ?? 0) ? [index] : []));

function expectLoadingsAndScores(reference: PcaCase): void {
  const loadings = spilledBeside(pcaFormula(reference, "loadings"), reference.cells);
  const scores = spilledRows(pcaFormula(reference, "scores"), reference.cells, reference.cells.length);
  const scoreScale = Math.sqrt(reference.eigenvalues[0] ?? 1);
  definedComponents(reference).forEach((index) => {
    const engine = loadings.map((_, row) => numberAt(loadings, row, index));
    assert.ok(sameUpToSign(engine, reference.components[index] ?? [], VECTOR_TOLERANCE), `loadings ${index}`);
    assert.ok(sameUpToSign(engine, columnOf(reference.statsmodelsLoadings, index), VECTOR_TOLERANCE), `statsmodels loadings ${index}`);
    assert.ok(leadsPositive(engine), `sign ${index}`);
    const kept = reference.kept.map((row) => numberAt(scores, row, index));
    assert.ok(sameUpToSign(kept, columnOf(reference.scores, index), VECTOR_TOLERANCE, scoreScale), `scores ${index}`);
  });
}

describe("PCA against scikit-learn and statsmodels", () => {
  it("answers each case's eigenvalues and variance ratios", () => {
    pcaCases.forEach(expectSummary);
  });

  it("answers each case's loadings and scores up to a sign per component, the largest loading positive", () => {
    pcaCases.forEach(expectLoadingsAndScores);
  });

  it("covers both scalings, a count left out, rows left out and more columns than rows", () => {
    assert.ok(pcaCases.some(({ standardize }) => standardize) && pcaCases.some(({ standardize }) => !standardize));
    assert.ok(pcaCases.some(({ count }) => count === null) && pcaCases.some(({ count }) => count !== null));
    assert.ok(pcaCases.some(({ kept, cells }) => kept.length < cells.length));
    assert.ok(pcaCases.some(({ kept, cells }) => kept.length <= (cells[0]?.length ?? 0)));
  });
});

const factorFormula = ({ cells, factors }: FactorCase, rotation: string, part: string): string =>
  `=FACTOR.ANALYSIS(${rangeOf(cells)}, ${factors}, "${rotation}", "${part}")`;

/** The loadings matrix spilled by `formula`, as numbers. */
const spilledMatrix = (formula: string, cells: number[][]): number[][] => {
  const table = spilledBeside(formula, cells);
  return table.map((row, r) => row.map((_, c) => numberAt(table, r, c)));
};

function expectColumns(engine: number[][], expected: number[][], tolerance: number, label: string): void {
  assert.equal(engine.length, expected.length, label);
  (expected[0] ?? []).forEach((_, col) => {
    const column = columnOf(engine, col);
    assert.ok(sameUpToSign(column, columnOf(expected, col), tolerance), `${label} factor ${col + 1}: ${JSON.stringify(column)}`);
    assert.ok(leadsPositive(column), `${label} sign ${col + 1}`);
  });
}

function expectFactorCase(reference: FactorCase): void {
  const communality = spilledMatrix(factorFormula(reference, "none", "communality"), reference.cells).map((row) => row[0] ?? Number.NaN);
  const uniqueness = spilledMatrix(factorFormula(reference, "none", "uniqueness"), reference.cells).map((row) => row[0] ?? Number.NaN);
  reference.communality.forEach((expected, index) => {
    assert.ok(Math.abs((communality[index] ?? Number.NaN) - expected) <= FACTOR_TOLERANCE, `communality ${index}`);
    assert.ok(Math.abs((uniqueness[index] ?? Number.NaN) - (1 - expected)) <= FACTOR_TOLERANCE, `uniqueness ${index}`);
  });
  expectColumns(spilledMatrix(factorFormula(reference, "none", "loadings"), reference.cells), reference.unrotated, FACTOR_TOLERANCE, "unrotated");
  const rotated = spilledMatrix(factorFormula(reference, "varimax", "loadings"), reference.cells);
  expectColumns(rotated, reference.varimax, FACTOR_TOLERANCE, "varimax");
  expectColumns(rotated, reference.varimaxDefault, ROTATION_TOLERANCE, "statsmodels' default varimax");
  assert.ok(varimaxObjective(rotated) <= reference.varimaxObjective + FACTOR_TOLERANCE * Math.abs(reference.varimaxObjective), "varimax criterion");
  expectColumns(spilledMatrix(factorFormula(reference, "promax", "loadings"), reference.cells), reference.promax, ROTATION_TOLERANCE, "promax");
}

describe("FACTOR.ANALYSIS against statsmodels", () => {
  it("answers each case's communalities, and its loadings unrotated, varimax and promax up to a sign per factor", () => {
    factorCases.forEach(expectFactorCase);
  });

  it("covers one, two and three factors", () => {
    [1, 2, 3].forEach((count) =>
      assert.ok(
        factorCases.some(({ factors }) => factors === count),
        String(count),
      ),
    );
  });
});

const TABLE = [
  [2.5, 2.4, 1],
  [0.5, 0.7, 2],
  [2.2, 2.9, 1.5],
  [1.9, 2.2, 3],
  [3.1, 3.0, 2.2],
  [2.3, 2.7, 0.4],
];

// A table whose one-factor principal-axis fit drives a communality past 1 and never settles.
const HEYWOOD = [...TABLE, [2, 1.6, 1], [1, 1.1, 2.8], [1.5, 1.6, 1.1], [1.1, 0.9, 0.5]];

const first = (formula: string, rows: readonly (readonly (number | string | boolean)[])[] = TABLE): CellValue => spilledBeside(formula, rows)[0]?.[0] ?? "";

describe("PCA's arguments and rows", () => {
  it("answers #DIV/0! for fewer than two complete rows, and for a constant column only when standardizing", () => {
    assert.equal(first("=PCA(A1:C1)"), "#DIV/0!");
    assert.equal(
      first("=PCA(A1:C2)", [
        [1, 2, 3],
        ["", 2, 3],
      ]),
      "#DIV/0!",
    );
    const constant = TABLE.map(([a = 0, b = 0]) => [a, b, 7]);
    assert.equal(first("=PCA(A1:C6)", constant), "#DIV/0!");
    assert.equal(first("=PCA(A1:C6, , FALSE)", constant), "component");
  });

  it("answers #NUM! for a count below 1 or past min(rows, columns), and truncates one between", () => {
    assert.equal(first("=PCA(A1:C6, 0)"), "#NUM!");
    assert.equal(first("=PCA(A1:C6, 4)"), "#NUM!");
    assert.equal(first("=PCA(A1:C2, 3)", TABLE.slice(0, 2)), "#NUM!");
    assert.equal(spilledBeside("=PCA(A1:C6, 2.9)", TABLE).length, 3);
  });

  it("answers #VALUE! for an unknown part or a standardize that is no flag, and an error cell itself", () => {
    assert.equal(first('=PCA(A1:C6, , , "weights")'), "#VALUE!");
    assert.equal(first('=PCA(A1:C6, , "maybe")'), "#VALUE!");
    assert.equal(first('=PCA(A1:C6, "two")'), "#VALUE!");
    assert.equal(first("=PCA(A1:C6)", [...TABLE.slice(0, 5), [1, "=NA()", 2]]), "#N/A");
    assert.equal(first("=PCA({1,#N/A;3,4}, , , , 1/0)"), "#N/A");
    assert.equal(
      first('=PCA(A1:C2, , , , "x")', [
        ["a", "=NA()", "c"],
        [1, 2, 3],
      ]),
      "#N/A",
    );
  });

  it("answers #NUM! for a count below 1 before anything the data would answer", () => {
    assert.equal(first("=PCA({1,2,7;2,3,7}, 0)"), "#NUM!");
    assert.equal(first("=FACTOR.ANALYSIS({1,2,7;2,3,7}, 0.5)"), "#NUM!");
    assert.equal(first("=FACTOR.ANALYSIS({1,2,7;2,3,7}, )"), "#NUM!");
    assert.equal(first("=PCA({1,2,7;2,3,7}, 3)"), "#NUM!");
    assert.equal(first("=FACTOR.ANALYSIS({1,2,7;2,3,7}, 4)"), "#NUM!");
    assert.equal(first("=PCA({1,2,7}, 3)"), "#DIV/0!");
  });
});

describe("PCA's arguments and rows", () => {
  it("leaves out a row holding a blank, text or a logical, and answers it blank among the scores", () => {
    const holed: (number | string | boolean)[][] = [...TABLE, [1, "", 2], [1, "x", 2], [1, true, 2]];
    const scores = spilledRows('=PCA(A1:C9, 2, TRUE, "scores")', holed, holed.length);
    const plain = spilledBeside('=PCA(A1:C6, 2, TRUE, "scores")', TABLE);
    assert.deepEqual(scores.slice(0, 6), plain);
    assert.deepEqual(scores.slice(6), [
      ["", ""],
      ["", ""],
      ["", ""],
    ]);
    const leading = spilledRows('=PCA(A1:C7, 2, TRUE, "scores")', [[1, "", 2], ...TABLE], TABLE.length + 1);
    assert.deepEqual(leading, [["", ""], ...plain]);
  });

  it("names the loadings and the scores from a header row", () => {
    const named = [["a", "b", "c"], ...TABLE];
    const loadings = spilledBeside('=PCA(A1:C7, 2, TRUE, "loadings", TRUE)', named);
    assert.deepEqual(loadings[0], ["", "PC1", "PC2"]);
    assert.deepEqual(
      loadings.slice(1).map((row) => row[0]),
      ["a", "b", "c"],
    );
    assert.deepEqual(spilledBeside('=PCA(A1:C7, 2, TRUE, "scores", TRUE)', named)[0], ["PC1", "PC2"]);
  });
});

describe("FACTOR.ANALYSIS's arguments", () => {
  const correlated = TABLE.map(([a = 0, b = 0, c = 0], row) => [a, b, c, a + c + row / 10]);

  it("answers #NUM! for a count below 1 or past the correlation's rank, a singular correlation and a fit that never settles", () => {
    assert.equal(first("=FACTOR.ANALYSIS(A1:C6, 0)"), "#NUM!");
    assert.equal(first("=FACTOR.ANALYSIS(A1:C6, 4)"), "#NUM!");
    assert.equal(
      first(
        "=FACTOR.ANALYSIS(A1:D6, 1)",
        TABLE.map(([a = 0, b = 0, c = 0]) => [a, b, c, a]),
      ),
      "#NUM!",
    );
    assert.equal(first("=FACTOR.ANALYSIS(A1:C10, 1)", HEYWOOD), "#NUM!");
  });

  it("answers #DIV/0! for a constant column and #VALUE! for an unknown rotation or part", () => {
    assert.equal(
      first(
        "=FACTOR.ANALYSIS(A1:D6, 1)",
        TABLE.map(([a = 0, b = 0, c = 0]) => [a, b, c, 5]),
      ),
      "#DIV/0!",
    );
    assert.equal(first('=FACTOR.ANALYSIS(A1:D6, 1, "oblimin")', correlated), "#VALUE!");
    assert.equal(first('=FACTOR.ANALYSIS(A1:D6, 1, , "scores")', correlated), "#VALUE!");
  });
});

describe("the listwise reader", () => {
  it("keeps the rows of numbers, answers the first error, and lays answers back with blanks", () => {
    const read = completeRows([[1, 2], ["", 3], [4, 5], [6]]);
    assert.ok(!isSpreadsheetErrorValue(read));
    assert.deepEqual(read, {
      rows: [
        [1, 2],
        [4, 5],
      ],
      kept: [0, 2],
      height: 4,
      width: 2,
    });
    assert.deepEqual(alignedRows([["a"], ["b"]], read, 1), [["a"], [""], ["b"], [""]]);
    assert.equal(completeRows([[1, NA_ERROR]]), NA_ERROR);
    assert.deepEqual(completeRows([]), { rows: [], kept: [], height: 0, width: 0 });
  });
});

describe("varimax's stopping rule", () => {
  // MULTIVARIATE_SEED=387093 drew these loadings: the iteration's bound falls at its second step.
  const recorded = [
    [0.445, 0.4785, 0.411],
    [0.11, 0.0085, -0.1085],
    [-0.12, -0.476, 0.0895],
    [0.3695, 0.2195, 0.303],
    [-0.388, 0.3465, 0.067],
    [-0.263, -0.068, 0.072],
    [-0.221, -0.37, 0.0215],
    [-0.2735, 0.1215, -0.2855],
    [0.451, 0.4055, 0.421],
  ];
  // statsmodels 0.15.0: orthomax_objective(rotate_factors(L, "varimax", tol=1e-14)[0], gamma=1).
  const STATSMODELS_OBJECTIVE = -0.1265645946796245;

  it("settles only when the bound moves by less than its share, a fall included", () => {
    assert.ok(hasSettled(1, 1 + 1e-14) && hasSettled(1, 1 - 1e-14) && hasSettled(1, 1));
    assert.ok(!hasSettled(1, 0.98) && !hasSettled(1, 1.02) && !hasSettled(0, 0.5));
  });

  it("iterates through a falling bound to statsmodels' optimum, never worse than the start", () => {
    const rotated = varimax(recorded);
    assert.ok(!isSpreadsheetErrorValue(rotated));
    assert.ok(Math.abs(varimaxObjective(rotated) - STATSMODELS_OBJECTIVE) <= FACTOR_TOLERANCE * Math.abs(STATSMODELS_OBJECTIVE));
    assert.ok(varimaxObjective(rotated) < varimaxObjective(recorded));
  });
});

describe("varimax on a slow climb", () => {
  // Loadings drawn by the property's generator whose bound had not settled within the earlier iteration limit, each with
  // statsmodels' optimum: the varimax criterion of rotate_factors' GPA run to a tolerance far tighter than its default.
  const slow: { seed: number; loadings: number[][]; optimum: number }[] = [
    {
      // A linear climb, close to the optimum at the earlier limit but not settled.
      seed: 4974,
      loadings: [
        [0.3735, 0.124, 0.125],
        [0.158, -0.498, 0.015],
        [-0.3815, 0.376, 0.0725],
        [-0.362, 0.3815, 0.132],
        [-0.202, 0.1445, -0.2505],
        [-0.2335, 0.258, 0.4925],
        [0.379, 0.376, -0.2705],
      ],
      optimum: -0.054517024475512495,
    },
    {
      // Paused at a saddle at the earlier limit, its projected gradient below statsmodels' tol: only settling reaches the optimum.
      seed: 5221,
      loadings: [
        [0.3605, 0.0485, -0.142],
        [-0.489, -0.041, -0.2575],
        [0.343, -0.0035, -0.0095],
        [0.4985, 0.2695, 0.3025],
        [0.4295, -0.399, -0.0925],
        [0.4335, 0.4915, 0.0325],
      ],
      optimum: -0.05908747395152505,
    },
    {
      // statsmodels' default rotate_factors stops at its own max_tries here, short of this optimum.
      seed: 17802,
      loadings: [
        [-0.3785, 0.227, -0.2725],
        [0.083, 0.371, -0.4185],
        [0.035, 0.1305, 0.3725],
        [0.4335, 0.13, -0.103],
        [0.1385, -0.492, -0.303],
        [-0.3695, -0.3745, -0.3895],
        [-0.0255, 0.159, 0.2585],
        [0.0475, -0.363, 0.2865],
        [0.1105, 0.0475, 0.489],
      ],
      optimum: -0.06637599697922886,
    },
  ];

  slow.forEach(({ seed, loadings, optimum }) => {
    it(`reaches statsmodels' optimum and keeps the communalities (MULTIVARIATE_SEED=${seed})`, () => {
      const rotated = varimax(loadings);
      assert.ok(!isSpreadsheetErrorValue(rotated));
      assert.ok(Math.abs(varimaxObjective(rotated) - optimum) <= FACTOR_TOLERANCE * Math.abs(optimum));
      rowSquares(rotated).forEach((value, row) => assert.ok(Math.abs(value - (rowSquares(loadings)[row] ?? 0)) <= VECTOR_TOLERANCE));
    });
  });
});

const baseSeed = Number(process.env["MULTIVARIATE_SEED"] ?? Date.now() % 1_000_000);
const ROUNDS = 40;

const randomTable = (random: Random, rows: number, columns: number): number[][] =>
  Array.from({ length: rows }, () => Array.from({ length: columns }, () => Math.round((random() - 0.5) * 2000) / 100));

const gram = (matrix: number[][]): number[][] =>
  (matrix[0] ?? []).map((_, left) => (matrix[0] ?? []).map((_cell, right) => matrix.reduce((sum, row) => sum + (row[left] ?? 0) * (row[right] ?? 0), 0)));

const rowSquares = (matrix: number[][]): number[] => matrix.map((row) => row.reduce((sum, value) => sum + value * value, 0));

describe(`generated tables (seed ${baseSeed}; rerun with MULTIVARIATE_SEED=${baseSeed})`, () => {
  it("gives orthonormal loadings, ratios summing to one and scores whose variance is the eigenvalue", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: ROUNDS }).forEach(() => {
      const columns = 2 + Math.floor(random() * 4);
      const table = randomTable(random, columns + 2 + Math.floor(random() * 20), columns);
      const centred = centredData(table, random() < 0.5);
      const dispersion = isSpreadsheetErrorValue(centred) ? centred : dispersionMatrix(centred);
      const found = isSpreadsheetErrorValue(dispersion) ? dispersion : components(dispersion);
      assert.ok(!isSpreadsheetErrorValue(centred) && !isSpreadsheetErrorValue(found), JSON.stringify(table));
      gram(found.loadings).forEach((row, r) => row.forEach((value, c) => assert.ok(Math.abs(value - (r === c ? 1 : 0)) < VECTOR_TOLERANCE)));
      const summary = summaryTable(found.eigenvalues, columns);
      assert.ok(!isSpreadsheetErrorValue(summary) && Math.abs(Number(summary.at(-1)?.[3]) - 1) < EIGEN_TOLERANCE, "ratios sum to one");
      const scores = scoreRows(centred, found.loadings, columns);
      const variances = gram(scores).map((row, index) => (row[index] ?? 0) / (table.length - 1));
      variances.forEach((value, index) => assert.ok(Math.abs(value - (found.eigenvalues[index] ?? 0)) <= EIGEN_TOLERANCE * largest(found.eigenvalues)));
    });
  });

  it("rotates by varimax without changing the communalities, and never to a worse criterion", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: ROUNDS }).forEach(() => {
      const loadings = randomTable(random, 4 + Math.floor(random() * 6), 2 + Math.floor(random() * 2)).map((row) => row.map((value) => value / 20));
      const rotated = varimax(loadings);
      assert.ok(!isSpreadsheetErrorValue(rotated), JSON.stringify(loadings));
      rowSquares(rotated).forEach((value, index) => assert.ok(Math.abs(value - (rowSquares(loadings)[index] ?? 0)) < VECTOR_TOLERANCE));
      assert.ok(varimaxObjective(rotated) <= varimaxObjective(loadings) + VECTOR_TOLERANCE);
    });
  });
});
