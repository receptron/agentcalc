// IMPUTE's "iterative" method against scikit-learn 1.10.0's IterativeImputer and BayesianRidge
// (tests/tools/generate_impute_iterative_reference.py), then its argument and error rules, and properties of generated tables.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spilledBeside } from "./formulaAnswers.ts";
import { forTrials, pick } from "./seededRandom.ts";
import { ITERATIVE_WORK_LIMIT, KNN_WORK_LIMIT, imputed } from "../../src/engine/functions/impute-math.ts";
import { iterativeFill, iterativeWork, prepareWork, sweepWork, updateWork, type WorkBudget } from "../../src/engine/functions/iterative-impute-math.ts";
import { bayesianRidge } from "../../src/engine/functions/bayesian-ridge-math.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { NA_ERROR, NUM_ERROR, isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { tallKeptSvd } from "../../src/engine/functions/svd-math.ts";

interface IterativeCase {
  formula: string;
  rows: string[][];
  values: string[][];
  ran_out: boolean;
}

interface UnstableCase {
  kind: string;
  rows: string[][];
  values: string[][];
}

interface RidgeCase {
  x: number[][];
  y: number[];
  coef: number[];
  intercept: number;
}

const isStringGrid = (value: unknown): value is string[][] =>
  Array.isArray(value) && value.every((row) => Array.isArray(row) && row.every((cell) => typeof cell === "string"));
const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((cell) => typeof cell === "number");
const isIterativeCase = (value: unknown): value is IterativeCase =>
  typeof value === "object" &&
  value !== null &&
  "formula" in value &&
  typeof value.formula === "string" &&
  "rows" in value &&
  isStringGrid(value.rows) &&
  "values" in value &&
  isStringGrid(value.values) &&
  "ran_out" in value &&
  typeof value.ran_out === "boolean";
const isUnstableCase = (value: unknown): value is UnstableCase =>
  typeof value === "object" &&
  value !== null &&
  "kind" in value &&
  typeof value.kind === "string" &&
  "rows" in value &&
  isStringGrid(value.rows) &&
  "values" in value &&
  isStringGrid(value.values);
const isRidgeCase = (value: unknown): value is RidgeCase =>
  typeof value === "object" &&
  value !== null &&
  "x" in value &&
  Array.isArray(value.x) &&
  value.x.every(isNumbers) &&
  "y" in value &&
  isNumbers(value.y) &&
  "coef" in value &&
  isNumbers(value.coef) &&
  "intercept" in value &&
  typeof value.intercept === "number";

const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/impute-iterative-reference.json", import.meta.url), "utf8"));
const field = (name: string): unknown[] => {
  const value: unknown = typeof parsed === "object" && parsed !== null && name in parsed ? Reflect.get(parsed, name) : [];
  return Array.isArray(value) ? value : [];
};
const CASES = field("tables").filter(isIterativeCase);
const RIDGES = field("ridges").filter(isRidgeCase);
const UNSTABLE = field("unstable").filter(isUnstableCase);
const ample = (): WorkBudget => ({ work: Number.MAX_SAFE_INTEGER, fits: 0 });

// A fill is a regression on the table's other values, so its rounding scales with the table's largest magnitude, not
// with the fill; the engine's SVD (Jacobi) and scikit-learn's (LAPACK) round apart, and the rounds carry that on.
const TABLE_TOLERANCE = 1e-8;
// One fit has no rounds to carry rounding on: a coefficient sits near the doubles' spacing at the largest coefficient,
// the intercept ȳ − x̄·w at the size of the terms it is formed from.
const RIDGE_TOLERANCE = 1e-12;
// BayesianRidge shrinks a little towards no slope, so a fill sits near the line, not on it.
const NEAR_THE_LINE = 1e-3;
// The fixture's exactly collinear table: x₃ = x₁ = x₂ where known, so the row (4000, 0) is filled at half of 4000.
const EVEN_SPLIT = 2000;
// The bound docs/functions.md states.
const DOCUMENTED_LIMIT = 300_000_000;
// Two rows this wide, one cell blank, cost just under DOCUMENTED_LIMIT: past any smaller default.
const NEAR_LIMIT_WIDTH = 7_066;

const placed = (cell: string): number | string => (cell !== "" && !Number.isNaN(Number(cell)) ? Number(cell) : cell);
const largestKnown = (rows: string[][]): number =>
  Math.max(
    0,
    ...rows
      .flat()
      .map(placed)
      .filter((cell) => typeof cell === "number")
      .map(Math.abs),
  );

function cellMatches(actual: CellValue | undefined, expected: string, scale: number): boolean {
  if (expected === "") return actual === "" || actual === null || actual === undefined;
  const number = Number(expected);
  if (Number.isNaN(number)) return actual === expected;
  return typeof actual === "number" && Math.abs(actual - number) <= TABLE_TOLERANCE * scale;
}

describe("against scikit-learn", () => {
  it("reads every table of the fixture: a has_header case, a #VALUE! case, and tables that run out of rounds", () => {
    assert.ok(CASES.length > 50 && CASES.length === field("tables").length);
    assert.ok(CASES.some(({ formula }) => formula.includes("TRUE")));
    assert.ok(CASES.some(({ values }) => values[0]?.[0] === "#VALUE!"));
    assert.ok(CASES.some(({ ran_out }) => ran_out));
    assert.ok(RIDGES.length > 5 && RIDGES.length === field("ridges").length);
    assert.ok(UNSTABLE.length === field("unstable").length && UNSTABLE.length > 0);
  });

  it("spills IterativeImputer's table within 1e-8 of the table's largest magnitude, a column with no value left blank", () => {
    CASES.forEach(({ formula, rows, values }) => {
      const answer = spilledBeside(
        formula,
        rows.map((row) => row.map(placed)),
      );
      const scale = largestKnown(rows);
      values.forEach((row, r) =>
        row.forEach((expected, c) =>
          assert.ok(cellMatches(answer[r]?.[c], expected, scale), `${formula} [${r},${c}]: ${String(answer[r]?.[c])} vs ${expected}`),
        ),
      );
    });
  });

  it("fits BayesianRidge's coefficients within 1e-12 of the largest, the intercept within 1e-12 of its terms", () => {
    RIDGES.forEach(({ x, y, coef, intercept }) => {
      const fit = bayesianRidge({ ys: y, columns: (x[0] ?? []).map((_, column) => x.map((row) => row[column] ?? 0)) });
      assert.ok(!isSpreadsheetErrorValue(fit), JSON.stringify(x));
      assert.equal(fit.coefficients.length, coef.length, JSON.stringify(x));
      const largestCoefficient = Math.max(...coef.map(Math.abs));
      const interceptTerms = Math.abs(intercept) + largestCoefficient * Math.max(...x.flat().map(Math.abs));
      fit.coefficients.forEach((value, index) =>
        assert.ok(Math.abs(value - (coef[index] ?? Number.NaN)) <= RIDGE_TOLERANCE * largestCoefficient, `${JSON.stringify(x)} [${index}]`),
      );
      assert.ok(Math.abs(fit.intercept - intercept) <= RIDGE_TOLERANCE * interceptTerms, JSON.stringify(x));
    });
  });
});

// Matrices with columns near the subnormals that kept the pair-judged sweeps going to their limit: the last one's
// tangent, γ/(β − α) beside a much longer partner, rounded to 0 where θ overflows.
const ROUNDING_BACK: number[][][] = [
  [
    [9.39453918754206e-294, 0, 2, -3, 0],
    [-6.26302612502804e-294, 4, -1, 0, 2],
    [-1.252605225005608e-293, 0, -4, 0, -3],
    [0, 0, 0, -3, 4],
    [-6.26302612502804e-294, 1, -1, 0, 1],
  ],
  [
    [0, 0, 0],
    [0, -1, 1.909335227187253e-152],
    [-1.30375421396906e-310, -1, 3.818670454374506e-152],
    [-8.691694759794e-311, 0, 0],
  ],
  [
    [0, 0, 5.826828696250162e-157, 0, -1],
    [3.97874211e-315, 0, 5.826828696250162e-157, 0, -1],
    [0, -2, 0, 0, 4],
    [-1.32624737e-315, -3, 0, -1, 0],
    [1.32624737e-315, 0, 0, 1, -2],
  ],
];

// Columns whose squared lengths underflow though the columns are not 0: still rotated, on the pair shifted.
const UNDERFLOWING = [
  [
    [1, 0, 0],
    [0, 1e-200, 1e-200],
    [0, 0, 1e-200],
  ],
  [
    [1, 1e-200],
    [0, 1e-200],
  ],
  [
    [-1, -1.101803207925311e-280, 0],
    [2, 1.101803207925311e-280, 0],
    [1, 0, 0],
    [-2, 1.6527048118879665e-280, -2],
    [-1, -1.101803207925311e-280, 4],
  ],
];
const ORTHOGONAL = 1e-12;

const columnsOf = (matrix: number[][]): number[][] => (matrix[0] ?? []).map((_, j) => matrix.map((row) => row[j] ?? 0));
const dotOf = (a: readonly number[], b: readonly number[]): number => a.reduce((sum, value, k) => sum + value * (b[k] ?? 0), 0);

// Matrices with a column of only subnormal entries, which holds too few digits for its rotations to settle.
const SUBNORMAL_ENTRIES: number[][][] = [
  [
    [1.6578092e-316, -2.53e-321, 0, -2.7545080198132776e-281],
    [-2.4867138e-316, 0, -3, -2.7545080198132776e-281],
    [0, -5.06e-321, 2, 0],
  ],
  [
    [0, 1.6527048118879665e-280, -1.1665795231290236e-302, 3],
    [1.04300337117525e-309, 1.101803207925311e-280, 1.1665795231290236e-302, 0],
    [0, 0, 0, 0],
    [-3.4766779039175e-310, 1.6527048118879665e-280, -5.832897615645118e-303, 4],
  ],
];

describe("the pair-judged SVD near the subnormals", () => {
  it("makes columns orthogonal whose squared lengths underflow, beside a tiny partner or a large one", () => {
    UNDERFLOWING.forEach((matrix) => {
      const svd = tallKeptSvd(matrix, 0, { sweeps: 0 }, "pair");
      assert.ok(!isSpreadsheetErrorValue(svd));
      const left = columnsOf(svd.u);
      assert.equal(left.length, matrix[0]?.length);
      left.forEach((a, i) => left.forEach((b, j) => assert.ok(Math.abs(dotOf(a, b) - (i === j ? 1 : 0)) < ORTHOGONAL, `${i},${j}: ${dotOf(a, b)}`)));
    });
  });

  it("settles beside columns of very different lengths, and where a column holds only subnormal entries", () => {
    [...ROUNDING_BACK, ...SUBNORMAL_ENTRIES].forEach((matrix) => {
      const svd = tallKeptSvd(matrix, 0, { sweeps: 0 }, "pair");
      assert.ok(!isSpreadsheetErrorValue(svd) && svd.values.every(Number.isFinite), JSON.stringify(matrix));
    });
  });
});

describe("the tables at the edges of the contract", () => {
  it("fills exactly 0 where every known value is 0, though the rounds run out there", () => {
    const zero = CASES.find(({ rows }) => rows.flat().every((cell) => cell === "" || Number(cell) === 0));
    assert.ok(zero?.ran_out);
    assert.deepEqual(
      imputed(
        zero.rows.map((row) => row.map(placed)),
        "iterative",
        5,
      ),
      zero.rows.map((row) => row.map(() => 0)),
    );
    const width = zero.rows[0]?.length ?? 0;
    const budget = ample();
    iterativeFill(
      zero.rows.map((row) => row.map((cell) => (cell === "" ? Number.NaN : Number(cell)))),
      width,
      budget,
    );
    const targets = Array.from({ length: width }, (_, column) => zero.rows.some((row) => row[column] === "")).filter(Boolean).length;
    assert.equal(budget.fits, targets, "a round that moves nothing is not repeated");
  });

  it("splits an exactly collinear pair evenly, where scikit-learn's fill is LAPACK's rounding", () => {
    const collinear = UNSTABLE.filter(({ kind }) => kind === "collinear");
    assert.ok(collinear.length > 0);
    collinear.forEach(({ rows }) => {
      const answer = imputed(
        rows.map((row) => row.map(placed)),
        "iterative",
        5,
      );
      assert.ok(Array.isArray(answer) && answer.flat().every((cell) => typeof cell === "number" && Number.isFinite(cell)));
    });
    const exact = imputed(
      (collinear[1]?.rows ?? []).map((row) => row.map(placed)),
      "iterative",
      5,
    );
    assert.ok(Array.isArray(exact));
    assert.ok(Math.abs(Number(exact.at(-1)?.at(-1)) - EVEN_SPLIT) < NEAR_THE_LINE * EVEN_SPLIT, String(exact.at(-1)?.at(-1)));
  });
});

describe("the tables the stability screen sets aside", () => {
  it("answers finite fills where a tiny overlap, a rounded mean or a target nudged alone decides them, outside the contract", () => {
    const outside = UNSTABLE.filter(({ kind }) => kind === "outside");
    assert.ok(outside.length > 0);
    outside.forEach(({ rows }) => {
      const answer = imputed(
        rows.map((row) => row.map(placed)),
        "iterative",
        5,
      );
      assert.ok(Array.isArray(answer) && answer.flat().every((cell) => typeof cell === "number" && Number.isFinite(cell)));
      rows.forEach((row, r) => row.forEach((cell, c) => assert.ok(cell === "" || answer[r]?.[c] === Number(cell), `[${r},${c}]`)));
    });
  });

  it("keeps a predictor's spread far below its mean, as scikit-learn's mean does", () => {
    const offset = UNSTABLE.filter(({ kind }) => kind === "offset");
    assert.ok(offset.length > 0);
    offset.forEach(({ rows, values }) => {
      const answer = imputed(
        rows.map((row) => row.map(placed)),
        "iterative",
        5,
      );
      assert.ok(Array.isArray(answer));
      const scale = largestKnown(rows);
      values.forEach((row, r) =>
        row.forEach((expected, c) => assert.ok(cellMatches(answer[r]?.[c], expected, scale), `[${r},${c}] ${String(answer[r]?.[c])}`)),
      );
    });
  });
});

const TABLE: (number | string)[][] = [
  [1, 10],
  ["", 21],
  [3, ""],
  [4, 39],
];

describe("the argument and error rules", () => {
  it("reads the method in any case, reads #N/A as missing and keeps a header row", () => {
    const lower = spilledBeside('=IMPUTE(A1:B4,"iterative")', TABLE);
    assert.deepEqual(spilledBeside('=IMPUTE(A1:B4,"Iterative")', TABLE), lower);
    const withNa = TABLE.map((row) => row.map((cell) => (cell === "" ? "=NA()" : cell)));
    assert.deepEqual(spilledBeside('=IMPUTE(A1:B4,"iterative")', withNa), lower);
    assert.deepEqual(spilledBeside('=IMPUTE(A1:B5,"iterative",,TRUE)', [["x", "y"], ...TABLE]).slice(1), lower);
  });

  it("answers an error in the table, refuses text, and still checks k", () => {
    assert.equal(
      spilledBeside('=IMPUTE(A1:B3,"iterative")', [
        [1, 2],
        ["=1/0", ""],
        [3, 4],
      ])[0]?.[0],
      "#DIV/0!",
    );
    assert.equal(
      spilledBeside('=IMPUTE(A1:B3,"iterative")', [
        ["a", 1],
        ["", 2],
        ["b", 3],
      ])[0]?.[0],
      "#VALUE!",
    );
    assert.equal(
      spilledBeside('=IMPUTE(A1:B3,"iterative")', [
        ["=TRUE", 1],
        ["", 2],
        [1, 3],
      ])[0]?.[0],
      "#VALUE!",
    );
    assert.equal(spilledBeside('=IMPUTE(A1:B4,"iterative",0)', TABLE)[0]?.[0], "#NUM!");
    assert.equal(spilledBeside('=IMPUTE(A1:B4,"iterative",1.5)', TABLE)[0]?.[0], "#NUM!");
  });

  it("ignores a valid k: it counts neighbours, not rounds", () => {
    const byDefault = spilledBeside('=IMPUTE(A1:B4,"iterative")', TABLE);
    [1, 2, 50].forEach((k) => assert.deepEqual(spilledBeside(`=IMPUTE(A1:B4,"iterative",${k})`, TABLE), byDefault, String(k)));
  });
});

const NUMBERS = TABLE.map((row) => row.map((cell) => (typeof cell === "number" ? cell : Number.NaN)));
// TABLE's whole work in prepareWork's, sweepWork's and updateWork's units, as the fits charge it.
const TABLE_WORK = 2256;
// A table whose fits have three predictors, so each runs several sweeps; its whole work, as TABLE_WORK.
const SWEEPING: (number | string)[][] = [
  [1, 2, 4, 7],
  [2, 5, 3, ""],
  [3, 4, 9, 8],
  [4, 8, 6, 15],
  [5, 7, 12, 13],
  ["", 9, 10, 20],
];
const SWEEPING_WORK = 13_032;
const withBlankColumns = (rows: (number | string)[][]): (number | string)[][] => rows.map((row) => [...row, ...Array.from({ length: 500 }, () => "")]);

describe("the work bound", () => {
  it("charges each fit's preparation, sweeps and updates, and answers within exactly that work", () => {
    assert.equal(sweepWork(10, 3), 3 * 10 * 3 * 3);
    assert.equal(updateWork(10, 3), 10 * 3);
    assert.equal(prepareWork(10, 3), 24 * updateWork(10, 3));
    assert.equal(iterativeWork(10, 3, 2), 2 * (prepareWork(10, 3) + sweepWork(10, 3) + updateWork(10, 3)));
    const budget = ample();
    assert.ok(Array.isArray(iterativeFill(NUMBERS, 2, budget)));
    assert.equal(Number.MAX_SAFE_INTEGER - budget.work, TABLE_WORK);
    assert.ok(Array.isArray(imputed(TABLE, "iterative", 5, TABLE_WORK)));
    assert.equal(imputed(TABLE, "iterative", 5, TABLE_WORK - 1), NUM_ERROR);
    assert.ok(Array.isArray(imputed(SWEEPING, "iterative", 5, SWEEPING_WORK)));
    assert.equal(imputed(SWEEPING, "iterative", 5, SWEEPING_WORK - 1), NUM_ERROR);
  });

  it("charges nothing for a column with no value, during the fits as before them", () => {
    assert.ok(Array.isArray(imputed(withBlankColumns(TABLE), "iterative", 5, TABLE_WORK)));
    assert.equal(imputed(withBlankColumns(TABLE), "iterative", 5, TABLE_WORK - 1), NUM_ERROR);
    assert.ok(Array.isArray(imputed(withBlankColumns(SWEEPING), "iterative", 5, SWEEPING_WORK)));
    assert.equal(imputed(withBlankColumns(SWEEPING), "iterative", 5, SWEEPING_WORK - 1), NUM_ERROR);
  });

  it("refuses before any fit where the first round's least work passes the budget, and never overdraws it", () => {
    const least = iterativeWork(NUMBERS.length, 2, 2);
    const refused = { work: least - 1, fits: 0 };
    assert.equal(iterativeFill(NUMBERS, 2, refused), NUM_ERROR);
    assert.deepEqual(refused, { work: least - 1, fits: 0 });
    const ranOut = { work: least, fits: 0 };
    assert.equal(iterativeFill(NUMBERS, 2, ranOut), NUM_ERROR);
    assert.ok(ranOut.fits > 0 && ranOut.work >= 0, JSON.stringify(ranOut));
  });

  it("counts only the columns with a value, and answers a table that needs no fit", () => {
    const wideEmpty = [[1], [""], [3]].map((row) => [...row, ...Array.from({ length: 500 }, () => "")]);
    const answer = imputed(wideEmpty, "iterative", 5);
    assert.ok(Array.isArray(answer));
    assert.deepEqual(answer[1]?.slice(0, 2), [2, ""]);
    assert.deepEqual(imputed([Array.from({ length: 500 }, () => "")], "iterative", 5), [Array.from({ length: 500 }, () => "")]);
    assert.ok(
      Array.isArray(
        imputed(
          [
            [1, 2],
            [3, 4],
          ],
          "iterative",
          5,
          0,
        ),
      ),
    );
    const complete = Array.from({ length: 64 }, (_, row) => Array.from({ length: 16_384 }, (_, column) => row + column));
    assert.deepEqual(imputed(complete, "iterative", 5), complete);
  });
});

describe("the default work bound", () => {
  it("holds the documented bound, and refuses a table whose first round alone passes it", () => {
    assert.equal(ITERATIVE_WORK_LIMIT, DOCUMENTED_LIMIT);
    const wide = Array.from({ length: 800 }, (_, row) => Array.from({ length: 80 }, (_, column): number | string => (row === column ? "" : row + column)));
    assert.ok(iterativeWork(800, 80, 80) > ITERATIVE_WORK_LIMIT);
    assert.equal(imputed(wide, "iterative", 5), NUM_ERROR);
  });

  it("answers by default a table whose work comes just under the documented bound", () => {
    const zeros = (): (number | string)[] => Array.from({ length: NEAR_LIMIT_WIDTH }, () => 0);
    const table = [zeros(), zeros()];
    table[1][0] = "";
    assert.deepEqual(imputed(table, "iterative", 5), [zeros(), zeros()]);
    assert.equal(imputed(table, "iterative", 5, KNN_WORK_LIMIT), NUM_ERROR);
  });
});

describe("the tables the rounds do not reach", () => {
  it("fills by the mean where one column has a known value, and leaves a table with nothing missing as it is", () => {
    assert.deepEqual(
      imputed(
        [
          [1, ""],
          ["", NA_ERROR],
          [4, ""],
        ],
        "iterative",
        5,
      ),
      [
        [1, ""],
        [2.5, ""],
        [4, ""],
      ],
    );
    assert.deepEqual(imputed([[1], [""], [5]], "iterative", 5), [[1], [3], [5]]);
    assert.deepEqual(
      imputed(
        [
          [1, 2],
          [3, 5],
        ],
        "iterative",
        5,
      ),
      [
        [1, 2],
        [3, 5],
      ],
    );
  });

  it("fills a column that is a line in another close to that line", () => {
    const line = Array.from({ length: 12 }, (_, index) => [index, 2 * index + 1]);
    const holed = line.map((row, index) => (index % 4 === 1 ? [row[0] ?? 0, ""] : row));
    const answer = iterativeFill(
      holed.map((row) => row.map((cell) => (typeof cell === "number" ? cell : Number.NaN))),
      2,
    );
    assert.ok(Array.isArray(answer));
    [1, 5, 9].forEach((index) => assert.ok(Math.abs((answer[index]?.[1] ?? 0) - (2 * index + 1)) < NEAR_THE_LINE, String(answer[index]?.[1])));
  });
});

describe("generated tables", () => {
  it("keeps every known cell, fills every missing cell of a column with a value, and answers the same twice", () => {
    forTrials(259, 40, (random) => {
      const width = 1 + Math.floor(random() * 4);
      const share = pick(random, [0.1, 0.3, 0.6]);
      const rows: (number | string)[][] = Array.from({ length: 2 + Math.floor(random() * 12) }, () =>
        Array.from({ length: width }, () => (random() < share ? "" : Math.round((random() - 0.5) * 2000) / 10)),
      );
      const answer = imputed(rows, "iterative", 5);
      assert.ok(Array.isArray(answer));
      assert.deepEqual(imputed(rows, "iterative", 5), answer);
      rows.forEach((row, r) =>
        row.forEach((cell, c) => {
          const columnKnown = rows.some((other) => typeof other[c] === "number");
          const got = answer[r]?.[c];
          assert.ok(cell === "" ? (columnKnown ? typeof got === "number" && Number.isFinite(got) : got === "") : got === cell, JSON.stringify(rows));
        }),
      );
    });
  });
});
