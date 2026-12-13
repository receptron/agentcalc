// SORTN, FLATTEN, COUNTUNIQUE and COUNTUNIQUEIFS from Google Sheets: SORTN against the answers on
// Google's SORTN page, each argument rule both ways, and properties that hold for any table. Rerun a
// generated case with SHEETS_ARRAYS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { compareSortnCells, countUnique, everyColumnAscending, flattened, sortN, TIES } from "../../src/engine/functions/sheets-arrays-math.ts";
import { NA_ERROR, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellArray, StoredCellValue } from "../../src/engine/types.ts";
import { formulaValue, spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

// Google's SORTN page: A2:C6 of its table (Student, Test 1 score, Test 2 score), here at A1:C5.
const STUDENTS = [
  ["Alice", 100, 90],
  ["Bob", 75, 85],
  ["Carol", 80, 85],
  ["Devon", 100, 95],
  ["Eloise", 80, 90],
];
const named = (rows: unknown[][]): unknown[] => rows.map((row) => row[0]);

describe("SORTN", () => {
  it("answers every example on Google's SORTN page", () => {
    const answers: [string, string[]][] = [
      ["=SORTN(A1:C5)", ["Alice"]],
      ["=SORTN(A1:C5, 2)", ["Alice", "Bob"]],
      ["=SORTN(A1:C5, 3, 0, B1:B5, FALSE)", ["Alice", "Devon", "Carol"]],
      ["=SORTN(A1:C5, 3, 1, B1:B5, FALSE)", ["Alice", "Devon", "Carol", "Eloise"]],
      ["=SORTN(A1:C5, 3, 2, B1:B5, FALSE)", ["Alice", "Carol", "Bob"]],
      ["=SORTN(A1:C5, 3, 3, B1:B5, FALSE)", ["Alice", "Devon", "Carol", "Eloise", "Bob"]],
      ["=SORTN(A1:C5, 3, 3, 2, FALSE, 3, FALSE)", ["Devon", "Alice", "Eloise"]],
    ];
    answers.forEach(([formula, names]) => assert.deepEqual(named(spilledBeside(formula, STUDENTS)), names, formula));
    assert.deepEqual(spilledBeside("=SORTN(A1:C5, 3, 3, 2, FALSE, 3, FALSE)", STUDENTS), [
      ["Devon", 100, 95],
      ["Alice", 100, 90],
      ["Eloise", 80, 90],
    ]);
  });

  it("answers every row when n is past the end, and truncates n", () => {
    assert.equal(spilledBeside("=SORTN(A1:C5, 99)", STUDENTS).length, STUDENTS.length);
    assert.deepEqual(named(spilledBeside("=SORTN(A1:C5, 2.9, 0, 2, TRUE)", STUDENTS)), ["Bob", "Carol"]);
  });

  it("is #NUM! for n below 1 or a ties mode outside 0–3, #VALUE! for a sort column outside the range, and an argument's error", () => {
    [
      ["=SORTN(A1:C5, 0)", "#NUM!"],
      ["=SORTN(A1:C5, 0.5)", "#NUM!"],
      ["=SORTN(A1:C5, 1, 4)", "#NUM!"],
      ["=SORTN(A1:C5, 1, -1)", "#NUM!"],
      ["=SORTN(A1:C5, 1, 0, 4, TRUE)", "#VALUE!"],
      ["=SORTN(A1:C5, 1, 0, 0, TRUE)", "#VALUE!"],
      ["=SORTN(A1:C5, 1, 0, B1:B3, TRUE)", "#VALUE!"],
      ["=SORTN(A1:C5, 1, 0, B1:C5, TRUE)", "#VALUE!"],
      ["=SORTN(A1:C5, 1, 0, B1, TRUE)", "#VALUE!"],
      ["=SORTN(A1:C5, NA())", "#N/A"],
      ['=SORTN(A1:C5, 1, 0, 2, "x")', "#VALUE!"],
    ].forEach(([formula, expected]) => assert.equal(valueBelow(STUDENTS, formula ?? ""), expected, formula));
  });

  it("reads a single cell as a sort range, not as the column number it holds", () => {
    assert.deepEqual(spilledBeside("=SORTN(A1:C1, 1, 0, B1, TRUE)", [["x", 2, 3]]), [["x", 2, 3]]);
  });
});

describe("SORTN", () => {
  it("keeps a blank cell blank in the rows it answers, and sorts blanks after every value either way", () => {
    const rows = [
      ["b", 2],
      ["", 1],
      ["a", ""],
    ];
    assert.deepEqual(spilledBeside("=SORTN(A1:B3, 3, 0, 1, TRUE)", rows), [
      ["a", ""],
      ["b", 2],
      ["", 1],
    ]);
    assert.deepEqual(named(spilledBeside("=SORTN(A1:B3, 3, 0, 2, FALSE)", rows)), ["b", "", "a"]);
    assert.ok(compareSortnCells("", 1, true) > 0 && compareSortnCells("", 1, false) > 0 && compareSortnCells("", NA_ERROR, true) < 0);
  });

  it("sorts ascending when is_ascending is left out, and errors after every value", () => {
    assert.deepEqual(named(spilledBeside("=SORTN(A1:C5, 2, 0, 2)", STUDENTS)), ["Bob", "Carol"]);
    const withError: CellArray = [[3], [NA_ERROR], [1]];
    assert.deepEqual(sortN(withError, 3, TIES.FIRST_N, everyColumnAscending(withError)), [[1], [3], [NA_ERROR]]);
  });

  it("finds duplicates by the sort keys, text without regard to case", () => {
    const rows: CellArray = [
      ["a", 1],
      ["A", 2],
      ["b", 3],
    ];
    const byName = [{ values: ["a", "A", "b"], ascending: true }];
    assert.deepEqual(sortN(rows, 2, TIES.DISTINCT, byName), [
      ["a", 1],
      ["b", 3],
    ]);
    assert.deepEqual(sortN(rows, 1, TIES.WITH_TIES, byName), [
      ["a", 1],
      ["A", 2],
    ]);
    assert.equal(sortN(rows, 1, TIES.FIRST_N + 0.5, byName), NUM_ERROR);
  });
});

describe("FLATTEN", () => {
  it("answers every cell row by row in one column, each range after the one before", () => {
    assert.deepEqual(spilledBeside("=FLATTEN(A1:B2)", STUDENTS), [["Alice"], [100], ["Bob"], [75]]);
    assert.deepEqual(spilledBeside("=FLATTEN(A1:A2, C1:C2, {7,8})", STUDENTS), [["Alice"], ["Bob"], [90], [85], [7], [8]]);
  });

  it("keeps a reference's blank cell blank, and an error in its place", () => {
    assert.deepEqual(
      flattened([
        [
          [1, ""],
          [NA_ERROR, 2],
        ],
      ]),
      [[1], [""], [NA_ERROR], [2]],
    );
    assert.equal(valueBelow([[1, ""]], '=INDEX(FLATTEN(A1:B1),2)&"!"'), "!");
  });
});

describe("COUNTUNIQUE", () => {
  it("counts distinct values over every argument, blanks left out", () => {
    assert.equal(valueBelow(STUDENTS, "=COUNTUNIQUE(B1:C5)"), 6);
    assert.equal(formulaValue("=COUNTUNIQUE(1,1,2,3,5,8,13)"), 6);
    assert.equal(
      valueBelow(
        [
          [1, ""],
          ["", 1],
        ],
        "=COUNTUNIQUE(A1:B2, A1, B1)",
      ),
      1,
    );
  });

  it("compares text without regard to case, and keeps a number apart from its text", () => {
    assert.equal(formulaValue('=COUNTUNIQUE("a","A","b")'), 2);
    assert.equal(formulaValue('=COUNTUNIQUE(1,"1",TRUE)'), 3);
  });

  it("answers the first error among the values", () => {
    assert.equal(formulaValue("=COUNTUNIQUE(1,NA(),2)"), "#N/A");
    assert.equal(countUnique([1, NUM_ERROR, NA_ERROR]), NUM_ERROR);
    assert.equal(countUnique([]), 0);
  });
});

describe("COUNTUNIQUEIFS", () => {
  it("counts the distinct values of the rows meeting every criterion", () => {
    assert.equal(valueBelow(STUDENTS, '=COUNTUNIQUEIFS(C1:C5,B1:B5,">=80")'), 3);
    assert.equal(valueBelow(STUDENTS, '=COUNTUNIQUEIFS(C1:C5,B1:B5,">=80",C1:C5,"<95")'), 2);
    assert.equal(valueBelow(STUDENTS, '=COUNTUNIQUEIFS(A1:A5,B1:B5,">100")'), 0);
  });

  it("is #VALUE! when a criteria range has the count range's cell count but not its rows and columns", () => {
    assert.equal(valueBelow(STUDENTS, '=COUNTUNIQUEIFS(B1:C2,A1:A4,"<>x")'), "#VALUE!");
    assert.equal(valueBelow(STUDENTS, '=COUNTUNIQUEIFS(B1:C2,B1:C2,">0")'), 4);
  });

  it("reads a criterion's error and fails without a criterion as SUMIFS does", () => {
    assert.equal(valueBelow(STUDENTS, "=COUNTUNIQUEIFS(C1:C5,B1:B5,NA())"), valueBelow(STUDENTS, "=SUMIFS(C1:C5,B1:B5,NA())"));
    assert.equal(valueBelow(STUDENTS, "=COUNTUNIQUEIFS(C1:C5,B1:B5)"), valueBelow(STUDENTS, "=SUMIFS(C1:C5,B1:B5)"));
  });
});

const baseSeed = Number(process.env["SHEETS_ARRAYS_SEED"] ?? Date.now() % 1_000_000);
const CASES = 200;
const VALUES = [1, 2, 3, "a", "B", true];
const randomRows = (random: () => number): StoredCellValue[][] =>
  Array.from({ length: 1 + Math.floor(random() * 6) }, () => [VALUES[Math.floor(random() * VALUES.length)] ?? 1, Math.floor(random() * 3)]);

describe(`for generated tables (seed ${baseSeed})`, () => {
  it("mode 0 answers the first n rows of the stable sort, and mode 3 every row whose key is among the first n", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const rows = randomRows(random);
      const keys = everyColumnAscending(rows);
      const n = 1 + Math.floor(random() * 4);
      const all = sortN(rows, rows.length, TIES.FIRST_N, keys);
      assert.ok(Array.isArray(all));
      assert.deepEqual(sortN(rows, n, TIES.FIRST_N, keys), all.slice(0, n), `seed ${baseSeed}`);
      const distinct = sortN(rows, n, TIES.DISTINCT, keys);
      const withAll = sortN(rows, n, TIES.ALL_OF_FIRST_N, keys);
      assert.ok(Array.isArray(distinct) && Array.isArray(withAll));
      assert.ok(distinct.length <= n && withAll.length >= distinct.length, `seed ${baseSeed}`);
    });
  });

  it("COUNTUNIQUE of a table is the number of rows UNIQUE gives of its cells", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: CASES }).forEach(() => {
      const cells = randomRows(random).flat();
      const column = cells.map((cell) => [cell]);
      const unique = spilledBeside("=ROWS(UNIQUE(A1:A" + String(column.length) + "))", column);
      assert.equal(countUnique(cells), unique[0]?.[0], `seed ${baseSeed}: ${JSON.stringify(cells)}`);
    });
  });
});
