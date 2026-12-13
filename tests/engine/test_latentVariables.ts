// PLS and MDS, which Excel and Google Sheets do not have. Checked against scikit-learn's PLSRegression and
// ClassicalMDS (fixtures/latent-reference.json, from tests/tools/generate_latent_reference.py), signs included:
// both sides turn each component the same way. Then the argument rules both ways, and generated properties,
// which print their seed; rerun them with LATENT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { seededRandom, type Random } from "./seededRandom.ts";

// Both sides run the same NIPALS steps and the same stopping rule; they differ by summation order only.
const PLS_TOLERANCE = 1e-9;
// Jacobi and LAPACK's eigh agree to rounding over the gap between neighbouring eigenvalues.
const MDS_TOLERANCE = 1e-8;
// Generated properties compare the engine with itself or with LINEST, through different arithmetic.
const PROPERTY_TOLERANCE = 1e-7;
const SUBNORMAL_TOLERANCE = 1e-4;

type Cells = (number | string)[][];

interface PlsCase {
  kind: "pls";
  x: Cells;
  y: Cells;
  kept: number[];
  count: number;
  coefficients: number[][];
  intercept: number[];
  predictions: number[][];
  xScores: number[][];
  yScores: number[][];
  xWeights: number[][];
  xLoadings: number[][];
  yLoadings: number[][];
}

interface MdsCase {
  kind: "mds";
  distances: number[][];
  count: number;
  embedding: number[][];
  eigenvalues: number[];
}

const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((cell) => typeof cell === "number");
const isMatrix = (value: unknown): value is number[][] => Array.isArray(value) && value.every(isNumbers);
const isCells = (value: unknown): value is Cells =>
  Array.isArray(value) && value.every((row) => Array.isArray(row) && row.every((cell) => typeof cell === "number" || typeof cell === "string"));
const field = (value: object, name: string): unknown => Reflect.get(value, name);
const PLS_MATRICES = ["coefficients", "predictions", "xScores", "yScores", "xWeights", "xLoadings", "yLoadings"];

const isPlsCase = (value: unknown): value is PlsCase =>
  isObject(value) &&
  field(value, "kind") === "pls" &&
  isCells(field(value, "x")) &&
  isCells(field(value, "y")) &&
  isNumbers(field(value, "kept")) &&
  isNumbers(field(value, "intercept")) &&
  typeof field(value, "count") === "number" &&
  PLS_MATRICES.every((name) => isMatrix(field(value, name)));

const isMdsCase = (value: unknown): value is MdsCase =>
  isObject(value) &&
  field(value, "kind") === "mds" &&
  typeof field(value, "count") === "number" &&
  isNumbers(field(value, "eigenvalues")) &&
  ["distances", "embedding"].every((name) => isMatrix(field(value, name)));

const isAnyCase = (value: unknown): value is PlsCase | MdsCase => isPlsCase(value) || isMdsCase(value);
const CASES = referenceCases("latent-reference.json", isAnyCase);
const PLS_CASES = CASES.filter(isPlsCase);
const MDS_CASES = CASES.filter(isMdsCase);

const COLUMN_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const letter = (index: number): string => COLUMN_LETTERS.charAt(index);
/** The range on sheet S of `width` columns from column `from`, `height` rows from row 1. */
const rangeAt = (from: number, width: number, height: number): string => `S!${letter(from)}1:${letter(from + width - 1)}${height}`;

/** The `height` × `width` block a formula on its own sheet spills from A1, with the data on sheet S. */
function spilledBlock(formula: string, rows: readonly (readonly StoredCellValue[])[], height: number, width: number): CellValue[][] {
  const sheets = new SpreadsheetEngine().calculateWorkbook([
    { name: "S", data: rows.map((row) => row.map((v) => ({ v }))) },
    { name: "F", data: [[{ v: formula }]] },
  ]);
  const answer = sheets[1]?.data ?? [];
  return Array.from({ length: height }, (_, row) => Array.from({ length: width }, (_cell, col) => answer[row]?.[col] ?? ""));
}

/** The `height` × `width` block, after checking the spill ends there: the row below and the column beside it blank. */
function exactSpill(formula: string, rows: readonly (readonly StoredCellValue[])[], height: number, width: number): CellValue[][] {
  const wider = spilledBlock(formula, rows, height + 1, width + 1);
  assert.ok(
    wider.every((row, index) => row[width] === "" && (index < height || row.every((cell) => cell === ""))),
    `${formula} spills ${height} × ${width}`,
  );
  return wider.slice(0, height).map((row) => row.slice(0, width));
}

const firstCell = (formula: string, rows: readonly (readonly StoredCellValue[])[]): CellValue => spilledBlock(formula, rows, 1, 1)[0]?.[0] ?? "";

/** Every number within `tolerance` of the expected, relative to the larger of 1 and its magnitude. */
function expectClose(actual: readonly (readonly CellValue[])[], expected: readonly (readonly number[])[], tolerance: number, label: string): void {
  assert.equal(actual.length, expected.length, `${label}: rows`);
  expected.forEach((row, r) =>
    row.forEach((value, c) => {
      const cell = actual[r]?.[c];
      assert.ok(
        typeof cell === "number" && Math.abs(cell - value) <= tolerance * Math.max(1, Math.abs(value)),
        `${label} [${r}][${c}]: ${String(cell)} vs ${value}`,
      );
    }),
  );
}

const plsSheet = ({ x, y }: PlsCase): Cells => x.map((row, index) => [...row, ...(y[index] ?? [])]);
const xWidthOf = ({ x }: PlsCase): number => x[0]?.length ?? 0;
const yWidthOf = ({ y }: PlsCase): number => y[0]?.length ?? 0;
const plsFormula = (reference: PlsCase, part: string): string =>
  `=PLS(${rangeAt(0, xWidthOf(reference), reference.x.length)}, ${rangeAt(xWidthOf(reference), yWidthOf(reference), reference.y.length)}, ${reference.count}, "${part}")`;

const plsPart = (reference: PlsCase, part: string, height: number, width: number): CellValue[][] =>
  exactSpill(plsFormula(reference, part), plsSheet(reference), height, width);

/** The rows of a per-row answer at the kept rows, after checking every other row is blank. */
function keptRows(answer: CellValue[][], { kept }: PlsCase): CellValue[][] {
  answer.forEach((row, index) => {
    if (!kept.includes(index))
      assert.ok(
        row.every((cell) => cell === ""),
        `row ${index} left out answers blank`,
      );
  });
  return kept.map((index) => answer[index] ?? []);
}

function expectPlsCase(reference: PlsCase, index: number): void {
  const label = `PLS case ${index}`;
  const [xWidth, yWidth, height, count] = [xWidthOf(reference), yWidthOf(reference), reference.x.length, reference.count];
  expectClose(plsPart(reference, "coefficients", xWidth + 1, yWidth), [reference.intercept, ...reference.coefficients], PLS_TOLERANCE, `${label} coefficients`);
  expectClose(keptRows(plsPart(reference, "predictions", height, yWidth), reference), reference.predictions, PLS_TOLERANCE, `${label} predictions`);
  expectClose(keptRows(plsPart(reference, "x_scores", height, count), reference), reference.xScores, PLS_TOLERANCE, `${label} x_scores`);
  expectClose(keptRows(plsPart(reference, "y_scores", height, count), reference), reference.yScores, PLS_TOLERANCE, `${label} y_scores`);
  expectClose(plsPart(reference, "x_weights", xWidth, count), reference.xWeights, PLS_TOLERANCE, `${label} x_weights`);
  expectClose(plsPart(reference, "x_loadings", xWidth, count), reference.xLoadings, PLS_TOLERANCE, `${label} x_loadings`);
  expectClose(plsPart(reference, "y_loadings", yWidth, count), reference.yLoadings, PLS_TOLERANCE, `${label} y_loadings`);
}

describe("PLS against scikit-learn's PLSRegression", () => {
  it("answers each case's coefficients, predictions, scores, weights and loadings", () => {
    PLS_CASES.forEach(expectPlsCase);
  });

  it("covers one and several Y columns, one and several components, rows left out and a constant first Y column", () => {
    assert.ok(PLS_CASES.some((reference) => yWidthOf(reference) === 1));
    assert.ok(PLS_CASES.some((reference) => yWidthOf(reference) > 1 && reference.count > 1));
    assert.ok(PLS_CASES.some((reference) => reference.count === 1));
    assert.ok(PLS_CASES.some((reference) => reference.kept.length < reference.x.length));
    assert.ok(
      PLS_CASES.some(({ y }) => y.every((row) => row[0] === y[0]?.[0])),
      "a constant first Y column",
    );
  });
});

const mdsFormula = ({ distances, count }: MdsCase): string => `=MDS(${rangeAt(0, distances.length, distances.length)}, ${count})`;

describe("MDS against scikit-learn's ClassicalMDS", () => {
  it("answers each case's coordinates", () => {
    MDS_CASES.forEach((reference, index) =>
      expectClose(
        exactSpill(mdsFormula(reference), reference.distances, reference.distances.length, reference.count),
        reference.embedding,
        MDS_TOLERANCE,
        `MDS case ${index}`,
      ),
    );
  });

  it("covers one to four dimensions", () => {
    assert.deepEqual([...new Set(MDS_CASES.map(({ count }) => count))].toSorted(), [1, 2, 3, 4]);
  });
});

// X: two columns; Y: one. Rows 1-6.
const BLOCKS: StoredCellValue[][] = [
  [1, 2, 3.1],
  [2, 1, 3.9],
  [3, 5, 8.2],
  [4, 3, 7.1],
  [5, 8, 12.9],
  [6, 4, 10.2],
];
const X = "S!A1:B6";
const Y = "S!C1:C6";

describe("PLS's arguments", () => {
  it("answers #N/A for blocks of different heights, and an error cell in X, then in Y", () => {
    assert.equal(firstCell("=PLS(S!A1:A2, 1/0, 1)", [["=NA()"], [1]]), "#N/A");
    assert.equal(firstCell(`=PLS(${X}, S!C1:C5, 1)`, BLOCKS), "#N/A");
    assert.equal(firstCell(`=PLS(${X}, ${Y}, 1)`, [[1, "=NA()", "=1/0"], ...BLOCKS.slice(1)]), "#N/A");
    assert.equal(firstCell(`=PLS(${X}, ${Y}, 1)`, [[1, 2, "=1/0"], ...BLOCKS.slice(1)]), "#DIV/0!");
  });

  it("answers #NUM! for a count below 1 before the data's own errors, and past min(rows, X's columns)", () => {
    assert.equal(firstCell(`=PLS(S!A1:B1, S!C1:C1, 0)`, BLOCKS), "#NUM!");
    assert.equal(firstCell(`=PLS(${X}, ${Y}, 0.9)`, BLOCKS), "#NUM!");
    assert.equal(firstCell(`=PLS(${X}, ${Y}, 3)`, BLOCKS), "#NUM!");
    assert.equal(firstCell(`=PLS(S!A1:B2, S!C1:C2, 2)`, BLOCKS), "#NUM!");
    assert.equal(typeof firstCell(`=PLS(${X}, ${Y}, 2.9)`, BLOCKS), "number");
  });

  it("answers #DIV/0! for fewer than two complete rows, and #VALUE! for an unknown part or a count that is no number", () => {
    assert.equal(firstCell(`=PLS(S!A1:B1, S!C1:C1, 1)`, BLOCKS), "#DIV/0!");
    assert.equal(
      firstCell(
        `=PLS(${X}, ${Y}, 1)`,
        BLOCKS.map((row, index) => (index > 0 ? [row[0] ?? 0, "", row[2] ?? 0] : row)),
      ),
      "#DIV/0!",
    );
    assert.equal(firstCell(`=PLS(${X}, ${Y}, 1, "loadings")`, BLOCKS), "#VALUE!");
    assert.equal(firstCell(`=PLS(${X}, ${Y}, "two")`, BLOCKS), "#VALUE!");
  });

  it("answers #NUM! when Y's residual vanishes before the last component, a constant Y included", () => {
    assert.equal(
      firstCell(
        `=PLS(${X}, ${Y}, 1)`,
        BLOCKS.map((row) => [row[0] ?? 0, row[1] ?? 0, 5]),
      ),
      "#NUM!",
    );
    // X's columns are orthogonal and Y is the first, so the first component explains Y exactly.
    const explained = [
      [-1, -1, -1],
      [1, -1, 1],
      [-1, 1, -1],
      [1, 1, 1],
    ];
    assert.equal(firstCell("=PLS(S!A1:B4, S!C1:C4, 2)", explained), "#NUM!");
    assert.equal(firstCell("=PLS(S!A1:B4, S!C1:C4, 1)", explained), 0);
  });
});

describe("PLS's numbers at the edges of double precision", () => {
  it("takes a spread about the centred column's own mean, as numpy's std does", () => {
    // The mean of 1e16 and 1e16 + 2 rounds to 1e16, so the centred column is 0, 2 and its spread √2, not 2.
    const scores = spilledBlock(
      '=PLS(S!A1:A2, S!B1:B2, 1, "x_scores")',
      [
        [1e16, 0],
        [1e16 + 2, 1],
      ],
      2,
      1,
    ).map((row) => row[0]);
    assert.deepEqual([scores[0], Math.abs(Number(scores[1]) - Math.SQRT2) < PROPERTY_TOLERANCE], [0, true], String(scores));
  });

  it("answers the scores and weights when only the coefficients on the raw data pass the largest number", () => {
    const formula = (part: string): CellValue => firstCell(`=PLS({-1E-160;1E-160}, {-1E150;1E150}, 1, "${part}")`, []);
    assert.equal(formula("coefficients"), "#NUM!");
    // X's squared deviations are subnormal, so its spread, and the scores with it, keep only a few digits.
    assert.ok(Math.abs(Number(formula("x_scores")) + Math.SQRT1_2) < SUBNORMAL_TOLERANCE);
    assert.ok(Math.abs(Number(formula("x_weights")) - 1) < PROPERTY_TOLERANCE);
  });

  it("takes the spread from deviations about the centred column's mean, so it stays finite where numpy's does", () => {
    const sheet = [
      [2 ** 564, -1],
      [2 ** 564 + 2 ** 512, 1],
    ];
    expectClose(exactSpill('=PLS(S!A1:A2, S!B1:B2, 1, "x_scores")', sheet, 2, 1), [[0], [Math.SQRT2]], PROPERTY_TOLERANCE, "scores");
  });

  it("answers #NUM! for coefficients or predictions whose coefficient table would not fit in a sheet, and the scores still", () => {
    const wide = (part: string): CellValue => firstCell(`=PLS(SEQUENCE(3,2000)^2, SEQUENCE(3,600), 1, "${part}")`, []);
    assert.equal(wide("coefficients"), "#NUM!");
    assert.equal(wide("predictions"), "#NUM!");
    assert.equal(typeof wide("x_scores"), "number");
  });

  it("answers #NUM! for a column whose spread passes the largest number, rather than dividing it to 0", () => {
    assert.equal(firstCell('=PLS({-1E200,-1;0,1;1E200,0}, {-1;0;1}, 1, "x_weights")', []), "#NUM!");
  });
});

describe("PLS's rows and constant columns", () => {
  it("divides a constant X column by 1, giving it a coefficient of 0", () => {
    const constant = BLOCKS.map((row) => [row[0] ?? 0, 7, row[2] ?? 0]);
    const [intercept, first, second] = spilledBlock(`=PLS(${X}, ${Y}, 1)`, constant, 3, 1).map((row) => row[0]);
    assert.equal(second, 0);
    assert.ok(typeof intercept === "number" && typeof first === "number" && first > 0);
  });

  it("leaves out a row holding a blank, text or a logical in X or Y, and answers it blank among the per-row parts", () => {
    const holes: StoredCellValue[][] = BLOCKS.map((row, index) => {
      if (index === 1) return [row[0] ?? 0, row[1] ?? 0, ""];
      if (index === 3) return [true, row[1] ?? 0, row[2] ?? 0];
      return index === 4 ? [row[0] ?? 0, "n/a", row[2] ?? 0] : row;
    });
    const predictions = spilledBlock(`=PLS(${X}, ${Y}, 1, "predictions")`, holes, 6, 1).map((row) => row[0]);
    assert.deepEqual([predictions[1], predictions[3], predictions[4]], ["", "", ""]);
    const kept = BLOCKS.filter((_, index) => ![1, 3, 4].includes(index));
    const refit = spilledBlock(`=PLS(S!A1:B3, S!C1:C3, 1, "predictions")`, kept, 3, 1).map((row) => row[0]);
    assert.deepEqual([predictions[0], predictions[2], predictions[5]], refit);
    refit.forEach((cell) => assert.equal(typeof cell, "number"));
  });
});

// Five points on a line at 0, 1, 3, 6 and 10, and their distances.
const LINE = [0, 1, 3, 6, 10];
const LINE_DISTANCES = LINE.map((from) => LINE.map((to) => Math.abs(to - from)));
const LINE_RANGE = "S!A1:E5";

describe("MDS's arguments", () => {
  it("answers #VALUE! for a matrix not square or not symmetric", () => {
    assert.equal(firstCell("=MDS(S!A1:E4)", LINE_DISTANCES), "#VALUE!");
    assert.equal(
      firstCell(
        `=MDS(${LINE_RANGE})`,
        LINE_DISTANCES.map((row, index) => (index === 0 ? [0, 2, ...row.slice(2)] : row)),
      ),
      "#VALUE!",
    );
  });

  it("answers #VALUE! for a cell that is no number, and an error cell itself", () => {
    assert.equal(
      firstCell(
        `=MDS(${LINE_RANGE})`,
        LINE_DISTANCES.map((row, index) => (index === 0 ? ["", ...row.slice(1)] : row)),
      ),
      "#VALUE!",
    );
    assert.equal(
      firstCell(
        `=MDS(${LINE_RANGE})`,
        LINE_DISTANCES.map((row, index) => (index === 2 ? ["=NA()", ...row.slice(1)] : row)),
      ),
      "#N/A",
    );
  });
});

describe("MDS's placements", () => {
  it("places points whose squared distances would overflow or underflow, the distances shifted by a power of two first", () => {
    expectClose(exactSpill("=MDS({0,1E200;1E200,0}, 1)", [], 2, 1), [[5e199], [-5e199]], PROPERTY_TOLERANCE, "1E200 apart");
    // Four collinear points, three of them together: 1.3E154 squared is finite, but the double centring is not.
    const collinear = "{0,1.3E154,1.3E154,1.3E154;1.3E154,0,0,0;1.3E154,0,0,0;1.3E154,0,0,0}";
    expectClose(exactSpill(`=MDS(${collinear}, 1)`, [], 4, 1), [[9.75e153], [-3.25e153], [-3.25e153], [-3.25e153]], PROPERTY_TOLERANCE, "collinear");
    const tiny = exactSpill("=MDS({0,1E-200;1E-200,0}, 1)", [], 2, 1).map((row) => [Number(row[0]) / 1e-200]);
    expectClose(tiny, [[0.5], [-0.5]], PROPERTY_TOLERANCE, "1E-200 apart, in units of 1E-200");
  });

  it("reads a symmetric matrix whose double centring rounds its mirrors apart", () => {
    assert.equal(typeof firstCell("=MDS({100000000,100000000,100000000;100000000,100000000,100000000;100000000,100000000,99999999}, 1)", []), "number");
  });

  it("answers #NUM! for a count below 1 or past the matrix's size", () => {
    assert.equal(firstCell(`=MDS(${LINE_RANGE}, 0)`, LINE_DISTANCES), "#NUM!");
    assert.equal(firstCell(`=MDS(${LINE_RANGE}, 6)`, LINE_DISTANCES), "#NUM!");
    assert.equal(typeof firstCell(`=MDS(${LINE_RANGE}, 5)`, LINE_DISTANCES), "number");
  });

  it("places points on a line along one axis, two columns by default, the second 0 up to rounding", () => {
    const spilled = spilledBlock(`=MDS(${LINE_RANGE})`, LINE_DISTANCES, 6, 3);
    assert.ok(
      spilled.every((row, index) => row[2] === "" && (index < 5 || row.every((cell) => cell === ""))),
      "spills 5 × 2",
    );
    const coordinates = spilled.slice(0, 5).map((row) => row.slice(0, 2));
    coordinates.flat().forEach((cell) => assert.equal(typeof cell, "number"));
    // The line's positions less their mean 4, turned so the largest, 6, is positive.
    const centred = [-4, -3, -1, 2, 6];
    coordinates.forEach((row, index) => assert.ok(Math.abs(Number(row[0]) - (centred[index] ?? 0)) < PROPERTY_TOLERANCE, `point ${index}`));
    coordinates.forEach((row) => assert.ok(Math.abs(Number(row[1])) < PROPERTY_TOLERANCE));
  });

  it("answers #NUM! when a kept eigenvalue is clearly negative, and the others alone otherwise", () => {
    // Three points with one distance past the sum of the other two: no Euclidean placement exists.
    const broken = [
      [0, 1, 5],
      [1, 0, 1],
      [5, 1, 0],
    ];
    assert.equal(firstCell("=MDS(S!A1:C3, 3)", broken), "#NUM!");
    assert.equal(typeof firstCell("=MDS(S!A1:C3, 2)", broken), "number");
  });
});

const baseSeed = Number(process.env["LATENT_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 12;
// Generated slopes lie in [-2, 2]; generated tables have a few rows more than the smallest a fit needs.
const SLOPE_RANGE = 2;
const EXTRA_ROWS = 10;
const MAX_PREDICTORS = 4;
const MAX_DIMENSION = 3;
// Generated cells are whole hundredths in [-10, 10].
const CELL_RANGE = 10;
const CELL_STEPS = 100;

const randomRows = (random: Random, rows: number, columns: number): number[][] =>
  Array.from({ length: rows }, () => Array.from({ length: columns }, () => Math.round((random() * 2 - 1) * CELL_RANGE * CELL_STEPS) / CELL_STEPS));

/** The block's numbers, after checking every cell holds one (a cell past the spill reads as blank). */
const numbersOf = (block: CellValue[][]): number[][] =>
  block.map((row) =>
    row.map((cell) => {
      assert.equal(typeof cell, "number", `a number, not ${String(cell)}`);
      return Number(cell);
    }),
  );
const between = (random: Random, low: number, high: number): number => low + Math.floor(random() * (high - low + 1));
const near = (actual: number, expected: number, scale = 1): boolean => Math.abs(actual - expected) <= PROPERTY_TOLERANCE * Math.max(scale, Math.abs(expected));

/** A random X of `columns` columns, then a Y column linear in it plus noise. */
function randomBlocks(random: Random, rows: number, columns: number): number[][] {
  const slopes = Array.from({ length: columns }, () => (random() * 2 - 1) * SLOPE_RANGE);
  return randomRows(random, rows, columns).map((row) => row.concat(row.reduce((sum, value, index) => sum + value * (slopes[index] ?? 0), random())));
}

interface Blocks {
  sheet: number[][];
  columns: number;
  xRange: string;
  yRange: string;
}

const blocksOf = (sheet: number[][], columns: number): Blocks => ({
  sheet,
  columns,
  xRange: rangeAt(0, columns, sheet.length),
  yRange: rangeAt(columns, 1, sheet.length),
});

/** PLS's single column of an answer, `height` rows. */
const plsColumn = ({ sheet, xRange, yRange }: Blocks, count: number, part: string, height: number): number[] =>
  numbersOf(spilledBlock(`=PLS(${xRange}, ${yRange}, ${count}, "${part}")`, sheet, height, 1)).map((row) => row[0] ?? 0);

function expectPredictionsFromCoefficients(blocks: Blocks, count: number): void {
  const [intercept = 0, ...slopes] = plsColumn(blocks, count, "coefficients", blocks.columns + 1);
  const predictions = plsColumn(blocks, count, "predictions", blocks.sheet.length);
  blocks.sheet.forEach((row, index) => {
    const expected = row.slice(0, blocks.columns).reduce((sum, value, column) => sum + value * (slopes[column] ?? 0), intercept);
    assert.ok(near(predictions[index] ?? 0, expected), `prediction ${index}`);
  });
}

function expectOrthogonalScores({ sheet, xRange, yRange }: Blocks, count: number): void {
  const scores = transposed(numbersOf(spilledBlock(`=PLS(${xRange}, ${yRange}, ${count}, "x_scores")`, sheet, sheet.length, count)));
  const products = scores.map((left) => scores.map((right) => left.reduce((sum, value, row) => sum + value * (right[row] ?? 0), 0)));
  products.forEach((row, left) =>
    row.forEach((product, right) => {
      if (left !== right)
        assert.ok(
          Math.abs(product) <= PROPERTY_TOLERANCE * Math.sqrt((products[left]?.[left] ?? 0) * (products[right]?.[right] ?? 0)),
          `scores ${left}, ${right}`,
        );
    }),
  );
}

const transposed = (rows: number[][]): number[][] => (rows[0] ?? []).map((_, col) => rows.map((row) => row[col] ?? 0));

/** LINEST's coefficients reordered as PLS answers them: the intercept, then X's columns in order. */
function olsCoefficients({ sheet, columns, xRange, yRange }: Blocks): number[] {
  const linest = numbersOf(spilledBlock(`=LINEST(${yRange}, ${xRange})`, sheet, 1, columns + 1))[0] ?? [];
  return [linest[columns] ?? 0, ...linest.slice(0, columns).toReversed()];
}

const euclideanDistance = (from: readonly number[], to: readonly number[]): number => Math.hypot(...from.map((value, index) => value - (to[index] ?? 0)));

/** MDS of the points' distances in one dimension more than theirs: the distances reproduced, the extra coordinate 0. */
function expectPointsPlaced(points: number[][]): void {
  const dimension = points[0]?.length ?? 0;
  const distances = points.map((from) => points.map((to) => euclideanDistance(from, to)));
  const placed = numbersOf(spilledBlock(`=MDS(${rangeAt(0, points.length, points.length)}, ${dimension + 1})`, distances, points.length, dimension + 1));
  const largest = distances.flat().reduce((most, value) => Math.max(most, value), 0);
  distances.forEach((row, from) =>
    row.forEach((distance, to) =>
      assert.ok(
        near(euclideanDistance((placed[from] ?? []).slice(0, dimension), (placed[to] ?? []).slice(0, dimension)), distance, largest),
        `distance ${from}-${to}`,
      ),
    ),
  );
  placed.forEach((row) => assert.ok(near(row[dimension] ?? 0, 0, largest), "the extra coordinate is 0"));
}

describe(`generated tables (seed ${baseSeed}; rerun with LATENT_SEED=${baseSeed})`, () => {
  it("gives predictions equal to intercept + X·coefficients, and mutually orthogonal X scores", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: TRIALS }).forEach(() => {
      const columns = between(random, 2, MAX_PREDICTORS + 1);
      const blocks = blocksOf(randomBlocks(random, between(random, columns + 1, columns + EXTRA_ROWS), columns), columns);
      const count = between(random, 1, columns);
      expectPredictionsFromCoefficients(blocks, count);
      expectOrthogonalScores(blocks, count);
    });
  });

  it("gives OLS's coefficients (LINEST's) with as many components as X has columns and one Y column", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: TRIALS }).forEach(() => {
      const columns = between(random, 1, MAX_PREDICTORS);
      const blocks = blocksOf(randomBlocks(random, between(random, columns + 2, columns + EXTRA_ROWS), columns), columns);
      const pls = plsColumn(blocks, columns, "coefficients", columns + 1);
      olsCoefficients(blocks).forEach((value, index) => assert.ok(near(pls[index] ?? 0, value), `coefficient ${index}`));
    });
  });

  it("reproduces points' distances by MDS in their own dimension, and answers a rounding dimension as 0", () => {
    const random = seededRandom(baseSeed + 2);
    Array.from({ length: TRIALS }).forEach(() => {
      const dimension = between(random, 1, MAX_DIMENSION);
      expectPointsPlaced(randomRows(random, between(random, dimension + 2, dimension + EXTRA_ROWS), dimension));
    });
  });
});
