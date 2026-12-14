// IMPUTE against scikit-learn 1.10.0's SimpleImputer and KNNImputer (tests/tools/generate_impute_reference.py),
// then its argument and error rules, and properties of generated tables.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spilledBeside } from "./formulaAnswers.ts";
import { isClose } from "./scipyReference.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import { IMPUTE_METHODS, KNN_WORK_LIMIT, imputed, isImputeMethod, knnWork, medianOf, mostFrequentOf } from "../../src/engine/functions/impute-math.ts";
import { compareDistance, donorOrder, sharedSquares, unitRow } from "../../src/engine/functions/knn-impute-math.ts";
import { UNIT_EXPONENT } from "../../src/engine/functions/exactRational.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { NA_ERROR, NUM_ERROR, type SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";

interface ImputeCase {
  formula: string;
  rows: string[][];
  values: string[][];
}

const isStringGrid = (value: unknown): value is string[][] =>
  Array.isArray(value) && value.every((row) => Array.isArray(row) && row.every((cell) => typeof cell === "string"));
const isImputeCase = (value: unknown): value is ImputeCase =>
  typeof value === "object" &&
  value !== null &&
  "formula" in value &&
  typeof value.formula === "string" &&
  "rows" in value &&
  isStringGrid(value.rows) &&
  "values" in value &&
  isStringGrid(value.values);

const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/impute-reference.json", import.meta.url), "utf8"));
const tables: unknown = typeof parsed === "object" && parsed !== null && "tables" in parsed ? parsed.tables : [];
const CASES = Array.isArray(tables) ? tables.filter(isImputeCase) : [];
const TOLERANCE = 1e-9;

/** A fixture cell as the sheet holds it: "" blank, a number written in full, else text. */
const placed = (cell: string): number | string => (cell !== "" && !Number.isNaN(Number(cell)) ? Number(cell) : cell);
const isBlank = (cell: CellValue | undefined): boolean => cell === "" || cell === null || cell === undefined;
const cellMatches = (actual: CellValue | undefined, expected: string): boolean => {
  if (expected === "") return isBlank(actual);
  const number = Number(expected);
  return Number.isNaN(number) ? actual === expected : isClose(actual, number, TOLERANCE);
};

// A squared difference of 1 in the exact units of 2^-1074.
const UNIT_SQUARED = (1n << BigInt(UNIT_EXPONENT)) ** 2n;

const FORMULA_PARTS = /^=IMPUTE\(A1:[A-Z]+\d+,"(\w+)",(\d+),(TRUE|FALSE)\)$/;

/** The rule's own table for a fixture case, header row kept, so its width can be checked: a spill's
 *  trailing blank column cannot be told from no column. */
function ruleTable(formula: string, rows: CellValue[][]): CellValue[][] | SpreadsheetError {
  const [, method = "", k = "", header = ""] = FORMULA_PARTS.exec(formula) ?? [];
  assert.ok(isImputeMethod(method), formula);
  const [first = [], ...rest] = rows;
  const body = header === "TRUE" ? rest : rows;
  const answer = imputed(body, method, Number(k));
  return Array.isArray(answer) && header === "TRUE" ? [first, ...answer] : answer;
}

const exactlyMatches = (actual: CellValue | undefined, expected: string): boolean => (expected === "" ? actual === "" : cellMatches(actual, expected));

describe("against scikit-learn", () => {
  it("reads every table of the fixture, each method and a has_header case among them", () => {
    assert.ok(CASES.length > 50 && Array.isArray(tables) && CASES.length === tables.length);
    ['"mean"', '"median"', '"most_frequent"', '"knn"', "TRUE"].forEach((part) =>
      assert.ok(
        CASES.some(({ formula }) => formula.includes(part)),
        part,
      ),
    );
    assert.ok(CASES.some(({ values }) => values[0]?.[0] === "#VALUE!"));
  });

  it("spills scikit-learn's table within 1e-9, a column with no value left blank", () => {
    CASES.forEach(({ formula, rows, values }) => {
      const answer = spilledBeside(
        formula,
        rows.map((row) => row.map(placed)),
      );
      values.forEach((row, r) =>
        row.forEach((expected, c) => assert.ok(cellMatches(answer[r]?.[c], expected), `${formula} [${r},${c}]: ${String(answer[r]?.[c])} vs ${expected}`)),
      );
    });
  });

  it("answers every cell of scikit-learn's table, a column with no value kept as blank cells", () => {
    CASES.filter(({ values }) => !(values[0]?.[0] ?? "").startsWith("#")).forEach(({ formula, rows, values }) => {
      const table = ruleTable(
        formula,
        rows.map((row) => row.map(placed)),
      );
      assert.ok(Array.isArray(table), formula);
      assert.deepEqual(
        table.map((row) => row.length),
        values.map((row) => row.length),
        formula,
      );
      values.forEach((row, r) => row.forEach((expected, c) => assert.ok(exactlyMatches(table[r]?.[c], expected), `${formula} [${r},${c}]`)));
    });
  });
});

const TABLE: (number | string)[][] = [
  [1, 10],
  ["", 20],
  [3, ""],
  [5, 40],
];

describe("the argument and error rules", () => {
  it("fills by the mean when the method is left out, and reads the method in any case", () => {
    assert.deepEqual(spilledBeside("=IMPUTE(A1:B4)", TABLE).slice(1, 3), [
      [3, 20],
      [3, 70 / 3],
    ]);
    assert.deepEqual(spilledBeside('=IMPUTE(A1:B4,"Median")', TABLE).slice(1, 3), [
      [3, 20],
      [3, 20],
    ]);
  });

  it("reads #N/A as missing, keeps a header row as it is, and answers another error", () => {
    const withNa: (number | string)[][] = [["x"], [1], ["=NA()"], [3]];
    assert.deepEqual(spilledBeside("=IMPUTE(A1:A4,,,TRUE)", withNa), [["x"], [1], [2], [3]]);
    assert.equal(spilledBeside("=IMPUTE(A1:A3)", [[1], ["=1/0"], [3]])[0]?.[0], "#DIV/0!");
  });

  it("refuses an unknown method, a k below 1 or not whole, and text for mean, median and knn", () => {
    assert.equal(spilledBeside('=IMPUTE(A1:B4,"mode")', TABLE)[0]?.[0], "#VALUE!");
    assert.equal(spilledBeside('=IMPUTE(A1:B4,"knn",0)', TABLE)[0]?.[0], "#NUM!");
    assert.equal(spilledBeside('=IMPUTE(A1:B4,"knn",1.5)', TABLE)[0]?.[0], "#NUM!");
    const text: (number | string)[][] = [
      ["a", 1],
      ["", 2],
      ["b", 3],
    ];
    ["mean", "median", "knn"].forEach((method) => assert.equal(spilledBeside(`=IMPUTE(A1:B3,"${method}")`, text)[0]?.[0], "#VALUE!", method));
    assert.deepEqual(spilledBeside('=IMPUTE(A1:B3,"most_frequent")', text)[1], ["a", 2]);
  });
});

describe("the refusals and the tables left as they are", () => {
  it("refuses a most_frequent column mixing numbers and text, or holding logicals", () => {
    assert.equal(spilledBeside('=IMPUTE(A1:A3,"most_frequent")', [["a"], [1], [""]])[0]?.[0], "#VALUE!");
    assert.equal(spilledBeside('=IMPUTE(A1:A3,"most_frequent")', [["=TRUE"], ["=TRUE"], [""]])[0]?.[0], "#VALUE!");
  });

  it("blanks a column with no known value, its #N/A cells too, for every method", () => {
    IMPUTE_METHODS.forEach((method) =>
      assert.deepEqual(
        imputed(
          [
            [1, NA_ERROR],
            [2, ""],
          ],
          method,
          1,
        ),
        [
          [1, ""],
          [2, ""],
        ],
        method,
      ),
    );
  });

  it("leaves a table with nothing missing as it is, and a column with no value blank", () => {
    assert.deepEqual(
      spilledBeside("=IMPUTE(A1:B2)", [
        [1, 2],
        [3, 4],
      ]),
      [
        [1, 2],
        [3, 4],
      ],
    );
    assert.deepEqual(
      imputed(
        [
          [1, ""],
          ["", ""],
          [3, ""],
        ],
        "knn",
        1,
      ),
      [
        [1, ""],
        [2, ""],
        [3, ""],
      ],
    );
  });
});

describe("the rules' parts", () => {
  it("takes numpy's median and the smallest of the most frequent values", () => {
    assert.equal(medianOf([3, 1, 2]), 2);
    assert.equal(medianOf([4, 1, 3, 2]), 2.5);
    assert.equal(medianOf([Number.MAX_VALUE, Number.MAX_VALUE]), Number.MAX_VALUE);
    assert.equal(medianOf([Number.MIN_VALUE, Number.MIN_VALUE]), Number.MIN_VALUE);
    // The mean is the exact one rounded once: no overflow past the largest number, no cancellation.
    assert.deepEqual(imputed([[1e308], [9e307], [""]], "mean", 1), [[1e308], [9e307], [9.5e307]]);
    const cancelling = imputed([[1e16], [0], [1], [1], [-1e16], [0], [1], [1], [""]], "mean", 1);
    assert.ok(Array.isArray(cancelling));
    assert.deepEqual(cancelling[8], [0.5]);
    const donors = imputed(
      [
        [1e308, 0],
        [9e307, 0],
        ["", 0],
      ],
      "knn",
      2,
    );
    assert.ok(Array.isArray(donors));
    assert.deepEqual(donors[2], [9.5e307, 0]);
    const distinct = Array.from({ length: 200_000 }, (_, index) => 200_000 - index);
    assert.equal(mostFrequentOf(distinct), 1);
    assert.equal(mostFrequentOf([3, 1, 3, 1, 2]), 1);
    assert.equal(mostFrequentOf(["b", "a", "b", "a"]), "a");
    assert.equal(mostFrequentOf(["B", "a"]), "B");
    assert.equal(mostFrequentOf([]), undefined);
  });
});

describe("knn's donors", () => {
  it("orders donors by nan_euclidean exactly, over the shared columns, none shared out of reach", () => {
    const rows = [
      [0, 0],
      [3, 4],
      [0, Number.NaN],
      [Number.NaN, 1],
    ];
    const units = rows.map(unitRow);
    assert.deepEqual(sharedSquares(units[0] ?? [], units[1] ?? []), { squares: 25n * UNIT_SQUARED, shared: 2n });
    assert.deepEqual(sharedSquares(units[2] ?? [], units[3] ?? []), { squares: 0n, shared: 0n });
    // Distance² 2·9 against 1·16 (columns / shared · Σ): the half-shared row is the farther.
    assert.equal(compareDistance({ squares: 9n, shared: 1n }, { squares: 16n, shared: 2n }), 1);
    assert.deepEqual(donorOrder(rows, 2), [0, 1]);
  });
});

describe("knn's donors at the edges of the doubles", () => {
  it("finds the nearer donor where the squares overflow, underflow, or a sum would lose them", () => {
    const nearest = (rows: CellValue[][]): CellValue | undefined => {
      const answer = imputed(rows, "knn", 1);
      assert.ok(Array.isArray(answer));
      return answer[0]?.at(-1);
    };
    assert.equal(
      nearest([
        [0, ""],
        [1.2e154, 10],
        [1e154, 20],
      ]),
      20,
    );
    assert.equal(
      nearest([
        [0, ""],
        [1.6e308, 10],
        [1.4e308, 20],
      ]),
      20,
    );
    assert.equal(
      nearest([
        [-1e308, ""],
        [1.7e308, 10],
        [1.6e308, 20],
      ]),
      20,
    );
    assert.equal(
      nearest([
        [0, ""],
        [3e-320, 10],
        [2e-320, 20],
      ]),
      20,
    );
    const zeros = (count: number): number[] => Array.from({ length: count }, () => 0);
    const ones = Array.from({ length: 64 }, () => 1);
    assert.equal(
      nearest([
        [...zeros(65), ""],
        [1e8, ...ones, 10],
        [1e8, 4, ...zeros(63), 20],
      ]),
      20,
    );
  });
});

describe("knn's order and its work limit", () => {
  it("counts the work as receivers × rows × (columns + log₂ rows), the limit itself allowed", () => {
    assert.equal(knnWork(800, 1024, 2), 800 * 1024 * 12);
    assert.equal(knnWork(0, 1024, 2), 0);
    assert.equal(knnWork(1, 1, 3), 3);
    // Not a power of two: log₂ 1000 is not rounded up to 10.
    assert.ok(isClose(knnWork(3, 1000, 2), 3 * 1000 * (2 + Math.log2(1000)), 1e-12));
    assert.ok(knnWork(3, 1000, 2) < 3 * 1000 * (2 + 10));
  });

  it("refuses knn just past the limit, which 50 receivers among 64 rows of 3119 columns reach exactly", () => {
    assert.equal(knnWork(50, 64, 3119), KNN_WORK_LIMIT);
    const table = (width: number): CellValue[][] =>
      Array.from({ length: 64 }, (_, row) => Array.from({ length: width }, (_, column) => (row < 50 && column === 0 ? "" : row + column)));
    assert.deepEqual(imputed(table(3120), "knn", 1), NUM_ERROR);
    // The same boundary on a small table, its limit given: the limit itself is answered, one less is not.
    const small = [
      [1, ""],
      [2, 20],
      [4, 40],
    ];
    const work = knnWork(1, 3, 2);
    assert.deepEqual(imputed(small, "knn", 1, work), [
      [1, 20],
      [2, 20],
      [4, 40],
    ]);
    assert.deepEqual(imputed(small, "knn", 1, work - 1), NUM_ERROR);
  });

  it("takes nearer rows first and rows at one distance in row order", () => {
    const rows: CellValue[][] = [
      [0, 1],
      [0, ""],
      [0, 3],
      [0, 5],
    ];
    assert.deepEqual(imputed(rows, "knn", 1), [
      [0, 1],
      [0, 1],
      [0, 3],
      [0, 5],
    ]);
    assert.deepEqual(imputed(rows, "knn", 2), [
      [0, 1],
      [0, 2],
      [0, 3],
      [0, 5],
    ]);
  });
});

const baseSeed = Number(process.env["IMPUTE_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 30;

const holedTable = (random: Random): CellValue[][] =>
  Array.from({ length: 2 + Math.floor(random() * 12) }, () => Array.from({ length: 3 }, () => (random() < 0.3 ? "" : Math.round(random() * 200 - 100) / 4)));

const known = (rows: CellValue[][], column: number): number[] => rows.map((row) => row[column]).filter((cell): cell is number => typeof cell === "number");

describe(`generated tables (seed ${baseSeed}; rerun with IMPUTE_SEED=${baseSeed})`, () => {
  it("keeps every known cell, and fills within the column's known range", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const rows = holedTable(random);
      const method = pick(random, ["mean", "median", "most_frequent", "knn"] as const);
      const answer = imputed(rows, method, 1 + Math.floor(random() * 4));
      assert.ok(Array.isArray(answer), method);
      rows.forEach((row, r) =>
        row.forEach((cell, c) => {
          const filled = answer[r]?.[c];
          const values = known(rows, c);
          if (cell !== "") return assert.equal(filled, cell);
          if (values.length === 0) return assert.equal(filled, "");
          assert.ok(typeof filled === "number" && filled >= Math.min(...values) && filled <= Math.max(...values), `${method} ${JSON.stringify(rows)}`);
        }),
      );
    });
  });

  it("knn with k at least the rows is the column mean for every row that shares a column", () => {
    forTrials(baseSeed + 1, TRIALS, (random) => {
      const rows = holedTable(random).map((row) => [Math.round(random() * 10), ...row]);
      const answer = imputed(rows, "knn", rows.length);
      assert.ok(Array.isArray(answer));
      rows.forEach((row, r) =>
        row.forEach((cell, c) => {
          const values = known(rows, c);
          if (cell !== "" || values.length === 0) return;
          const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
          assert.ok(isClose(answer[r]?.[c], mean, 1e-12), JSON.stringify(rows));
        }),
      );
    });
  });
});
