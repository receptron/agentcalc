// MERGE's cross join, indicator, validate and row count, each rule both ways, and properties over
// generated tables. Rerun a generated case with TABLE_MERGE_OPTIONS_SEED=<seed>.
//
// The examples are #1410's, from pandas 3.0.5:
//   python3 -c "import pandas as pd;
//     l=pd.DataFrame({'id':[1,2,3],'x':[10,20,30]}); r=pd.DataFrame({'id':[2,3,4],'y':['b','c','d']});
//     print(pd.merge(l,r,on='id',how='outer',indicator=True).astype(object).values.tolist());
//     print(pd.merge(pd.DataFrame({'a':[1,2]}), pd.DataFrame({'b':['x','y']}), how='cross').values.tolist());
//     pd.merge(l, pd.DataFrame({'id':[2,2],'y':['b','c']}), on='id', validate='one_to_one')"  # MergeError
// tests/engine/test_tableMergeOptionsReference.ts compares generated cases with pandas itself.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { MAX_TABLE_CELLS } from "../../src/engine/cellArray.ts";
import { BlankElement } from "../../src/engine/blankElementClass.ts";
import { pairCount } from "../../src/engine/functions/table-merge-count.ts";
import { indicatorName, PANDAS_INDICATOR, rowSource, withIndicator } from "../../src/engine/functions/table-merge-indicator.ts";
import { isMergeHow, mergedTable, type MergeHow, type MergeOptions } from "../../src/engine/functions/table-merge-join.ts";
import { JOIN_HOWS, joinedPairs, PANDAS_SUFFIXES, type MergeSide } from "../../src/engine/functions/table-merge-math.ts";
import { hasUniqueKeys, isValidMerge, validationNamed, type MergeValidation } from "../../src/engine/functions/table-merge-validate.ts";
import { NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellArray, CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const side = (header: CellValue[], body: CellValue[][], keys: number[]): MergeSide => ({ header, body, keys });
const keyed = (keys: CellValue[], name: string): MergeSide =>
  side(
    ["id", name],
    keys.map((key, row) => [key, row]),
    [0],
  );
const unkeyed = (values: CellValue[], name: string): MergeSide =>
  side(
    [name],
    values.map((value) => [value]),
    [],
  );
/** More rows than the square root of the sheet's cells: such a table joined with itself on one key is past the sheet. */
const PAST_SQUARE_ROOT = Math.ceil(Math.sqrt(MAX_TABLE_CELLS)) + 1;
const counting = (count: number): CellValue[] => Array.from({ length: count }, (_cell, at) => at);
const oneKeyThroughout = (name: string): MergeSide =>
  keyed(
    Array.from({ length: PAST_SQUARE_ROOT }, () => "k"),
    name,
  );
const options = (how: MergeHow, more: Partial<MergeOptions> = {}): MergeOptions => ({
  how,
  suffixes: PANDAS_SUFFIXES,
  indicator: null,
  validate: "many_to_many",
  ...more,
});

const SHEET: StoredCellValue[][] = [
  ["id", "x", "", "id", "y"],
  [1, 10, "", 2, "b"],
  [2, 20, "", 3, "c"],
  [3, 30, "", 4, "d"],
];

describe("MERGE options: #1410's examples", () => {
  it("an outer join with indicator says where each row came from", () => {
    assert.deepEqual(spilledBeside('=MERGE(A1:B4,D1:E4,"id",,"outer",,TRUE)', SHEET), [
      ["id", "x", "y", "_merge"],
      [1, 10, "", "left_only"],
      [2, 20, "b", "both"],
      [3, 30, "c", "both"],
      [4, "", "d", "right_only"],
    ]);
  });
  it("a cross join pairs every left row with every right row, left rows in order", () => {
    const sheet: StoredCellValue[][] = [
      ["a", "", "b"],
      [1, "", "x"],
      [2, "", "y"],
    ];
    assert.deepEqual(spilledBeside('=MERGE(A1:A3,C1:C3,,,"cross")', sheet), [
      ["a", "b"],
      [1, "x"],
      [1, "y"],
      [2, "x"],
      [2, "y"],
    ]);
  });
  it("validate one_to_one refuses a right key written twice", () => {
    const sheet: StoredCellValue[][] = [
      ["id", "x", "", "id", "y"],
      [1, 10, "", 2, "b"],
      [2, 20, "", 2, "c"],
    ];
    assert.deepEqual(spilledBeside('=MERGE(A1:B3,D1:E3,"id",,,,,"one_to_one")', sheet), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside('=MERGE(A1:B3,D1:E3,"id",,,,,"one_to_many")', sheet)[0], ["id", "x", "y"]);
  });
});

describe("MERGE options: reading the arguments", () => {
  it("names a custom indicator, and reads 1 and 0 as a sheet's flag", () => {
    assert.deepEqual(spilledBeside('=MERGE(A1:B4,D1:E4,"id",,,,"src")', SHEET)[0], ["id", "x", "y", "src"]);
    assert.deepEqual(spilledBeside('=MERGE(A1:B4,D1:E4,"id",,,,1)', SHEET)[0], ["id", "x", "y", "_merge"]);
    assert.deepEqual(spilledBeside('=MERGE(A1:B4,D1:E4,"id",,,,0)', SHEET)[0], ["id", "x", "y"]);
    assert.deepEqual(spilledBeside('=MERGE(A1:B4,D1:E4,"id",,,,FALSE,"1:1")', SHEET)[0], ["id", "x", "y"]);
  });
  it("answers an indicator's or validate's error value", () => {
    assert.deepEqual(spilledBeside('=MERGE(A1:B4,D1:E4,"id",,,,NA())', SHEET), [["#N/A"]]);
    assert.deepEqual(spilledBeside('=MERGE(A1:B4,D1:E4,"id",,,,,NA())', SHEET), [["#N/A"]]);
  });
  it("refuses keys with a cross join, a validate that is no name, and an indicator a header has", () => {
    [
      '=MERGE(A1:B4,D1:E4,"id",,"cross")',
      '=MERGE(A1:B4,D1:E4,,"id","cross")',
      '=MERGE(A1:B4,D1:E4,"id",,,,,"one_to_two")',
      '=MERGE(A1:B4,D1:E4,"id",,,,,1)',
      '=MERGE(A1:B4,D1:E4,"id",,,,,TRUE)',
      '=MERGE(A1:B4,D1:E4,"id",,,,"x")',
      '=MERGE(A1:B4,D1:E4,"id",,,,"id")',
      '=MERGE(A1:B4,D1:E4,"id",,"cross_join")',
    ].forEach((formula) => assert.deepEqual(spilledBeside(formula, SHEET), [["#VALUE!"]], formula));
  });
  it("still refuses a key join with its keys left out", () => {
    assert.deepEqual(spilledBeside("=MERGE(A1:B4,D1:E4,,)", SHEET), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside('=MERGE(A1:B4,D1:E4,,,"inner")', SHEET), [["#VALUE!"]]);
  });
  it("suffixes a cross join's clashing names", () => {
    assert.deepEqual(spilledBeside('=MERGE(A1:B2,D1:E2,,,"CROSS",{"_l","_r"},"src")', SHEET), [
      ["id_l", "x", "id_r", "y", "src"],
      [1, 10, 2, "b", "both"],
    ]);
  });
});

describe("rowSource and indicatorName", () => {
  it("says where a pair came from", () => {
    assert.equal(rowSource([0, 1]), "both");
    assert.equal(rowSource([0, null]), "left_only");
    assert.equal(rowSource([null, 3]), "right_only");
  });
  it("reads TRUE, a number but 0 and text as a name, and FALSE, 0, blank and a blank element as none", () => {
    assert.equal(indicatorName(true), PANDAS_INDICATOR);
    assert.equal(indicatorName(-2), PANDAS_INDICATOR);
    assert.equal(indicatorName("where"), "where");
    assert.equal(indicatorName(" "), " ");
    [false, 0, "", new BlankElement()].forEach((value) => assert.equal(indicatorName(value), null, String(value)));
    assert.equal(indicatorName(NA_ERROR), NA_ERROR);
  });
});

describe("withIndicator", () => {
  const table: CellArray = [
    ["id", "x_x", "x_y"],
    [1, 2, 3],
    [4, "", ""],
  ];
  it("adds the column last, a value per pair", () => {
    assert.deepEqual(
      withIndicator(
        table,
        [
          [0, 0],
          [1, null],
        ],
        "src",
        ["id", "x", "x"],
      ),
      [
        ["id", "x_x", "x_y", "src"],
        [1, 2, 3, "both"],
        [4, "", "", "left_only"],
      ],
    );
  });
  it("refuses a name a table had or a suffix made", () => {
    assert.equal(withIndicator(table, [], "x", ["id", "x", "x"]), VALUE_ERROR);
    assert.equal(withIndicator(table, [], "x_y", ["id", "x", "x"]), VALUE_ERROR);
  });
  it("keeps a header-only table to the header", () => {
    assert.deepEqual(withIndicator([["a"]], [], "_merge", ["a"]), [["a", "_merge"]]);
  });
});

describe("validationNamed and isValidMerge", () => {
  it("knows pandas' eight spellings in any case, and nothing else", () => {
    const named: [string, MergeValidation][] = [
      ["one_to_one", "one_to_one"],
      ["1:1", "one_to_one"],
      ["ONE_TO_MANY", "one_to_many"],
      ["1:M", "one_to_many"],
      ["many_to_one", "many_to_one"],
      ["m:1", "many_to_one"],
      ["Many_To_Many", "many_to_many"],
      ["M:M", "many_to_many"],
    ];
    named.forEach(([name, validation]) => assert.equal(validationNamed(name), validation, name));
    ["", "1:2", "one to one", "constructor", "toString", " 1:1"].forEach((name) => assert.equal(validationNamed(name), null, name));
  });
  it("finds repeated keys as the join matches them", () => {
    assert.ok(hasUniqueKeys(keyed([], "x")));
    assert.ok(hasUniqueKeys(keyed([1, "1", "a", "A", ""], "x")));
    assert.ok(!hasUniqueKeys(keyed(["", ""], "x")));
    assert.ok(!hasUniqueKeys(keyed([2, 2], "x")));
    assert.ok(hasUniqueKeys(unkeyed([5], "x")), "one row with no key");
    assert.ok(!hasUniqueKeys(unkeyed([5, 6], "x")), "two rows share the empty key");
  });
  it("checks only the sides the validation names", () => {
    const [unique, repeated] = [keyed([1, 2], "x"), keyed([1, 1], "y")];
    const expected: [MergeValidation, boolean, boolean][] = [
      ["one_to_one", false, false],
      ["one_to_many", true, false],
      ["many_to_one", false, true],
      ["many_to_many", true, true],
    ];
    expected.forEach(([validation, uniqueLeft, uniqueRight]) => {
      assert.equal(isValidMerge(unique, repeated, validation), uniqueLeft, `${validation}: repeats on the right`);
      assert.equal(isValidMerge(repeated, unique, validation), uniqueRight, `${validation}: repeats on the left`);
      assert.ok(isValidMerge(unique, unique, validation), validation);
    });
  });
});

describe("mergedTable", () => {
  it("joins on no key only for a cross join", () => {
    assert.equal(mergedTable(unkeyed([1], "a"), unkeyed([2], "b"), options("inner")), VALUE_ERROR);
    assert.equal(mergedTable(keyed([1], "a"), keyed([2], "b"), options("cross")), VALUE_ERROR);
    assert.deepEqual(mergedTable(unkeyed([1], "a"), unkeyed([2], "b"), options("cross")), [
      ["a", "b"],
      [1, 2],
    ]);
  });
  it("crosses empty tables to the header alone", () => {
    assert.deepEqual(mergedTable(unkeyed([], "a"), unkeyed([2], "b"), options("cross", { indicator: "_merge" })), [["a", "b", "_merge"]]);
  });
  it("validates a cross join as pandas does, on one shared key", () => {
    assert.ok(Array.isArray(mergedTable(unkeyed([1], "a"), unkeyed([2, 3], "b"), options("cross", { validate: "one_to_many" }))));
    assert.equal(mergedTable(unkeyed([1], "a"), unkeyed([2, 3], "b"), options("cross", { validate: "one_to_one" })), VALUE_ERROR);
  });
  it("refuses a join past the sheet before building it, and builds one that just fits", () => {
    const width = 2;
    const fitting = MAX_TABLE_CELLS / width - 1;
    assert.equal(mergedTable(unkeyed([1], "a"), unkeyed(counting(fitting + 1), "b"), options("cross")), NUM_ERROR);
    const built = mergedTable(unkeyed([1], "a"), unkeyed(counting(fitting), "b"), options("cross"));
    assert.equal(Array.isArray(built) ? built.length : built, fitting + 1);
    assert.equal(mergedTable(oneKeyThroughout("x"), oneKeyThroughout("y"), options("inner")), NUM_ERROR, "many to many");
  });
  it("answers a refused name before a size past the sheet", () => {
    const huge = unkeyed(counting(PAST_SQUARE_ROOT), "a");
    assert.equal(mergedTable(huge, huge, options("cross", { suffixes: ["", ""] })), VALUE_ERROR);
    assert.equal(mergedTable(huge, unkeyed([1], "b"), options("cross", { indicator: "a" })), VALUE_ERROR);
  });
  it("knows the cross join beside pandas' key joins", () => {
    assert.ok(isMergeHow("cross"));
    JOIN_HOWS.forEach((how) => assert.ok(isMergeHow(how)));
    ["", "Cross", "anti", "left_anti"].forEach((name) => assert.ok(!isMergeHow(name), name));
  });
});

const baseSeed = Number(process.env["TABLE_MERGE_OPTIONS_SEED"] ?? Date.now() % 1_000_000);
const ROUNDS = 150;
const KEYS: StoredCellValue[] = [1, 2, "1", "a", ""];
const TALLEST = 6;

const generatedSide = (random: Random, name: string): MergeSide =>
  keyed(
    Array.from({ length: Math.floor(random() * (TALLEST + 1)) }, () => pick(random, KEYS)),
    name,
  );

const rowsOf = (answer: ReturnType<typeof mergedTable>): CellArray => (Array.isArray(answer) ? answer.slice(1) : []);

describe(`MERGE options over generated tables (seed ${baseSeed})`, () => {
  it("counts as many rows as each join makes", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: ROUNDS }).forEach(() => {
      const [left, right] = [generatedSide(random, "x"), generatedSide(random, "y")];
      JOIN_HOWS.forEach((how) => assert.equal(pairCount(left, right, how), joinedPairs(left, right, how).length, `seed ${baseSeed}: ${how}`));
    });
  });
  it("crosses to every pair, and the indicator adds only its column", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: ROUNDS }).forEach(() => {
      const [left, right] = [generatedSide(random, "x"), generatedSide(random, "y")];
      const crossed = rowsOf(mergedTable({ ...left, keys: [] }, { ...right, keys: [] }, options("cross")));
      assert.equal(crossed.length, left.body.length * right.body.length, `seed ${baseSeed}`);
      JOIN_HOWS.forEach((how) => {
        const plain = mergedTable(left, right, options(how));
        const marked = mergedTable(left, right, options(how, { indicator: "src" }));
        assert.deepEqual(Array.isArray(marked) ? marked.map((row) => row.slice(0, -1)) : marked, plain, `seed ${baseSeed}: ${how}`);
      });
    });
  });
  it("marks left_only exactly the left rows with no partner in an outer join", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: ROUNDS }).forEach(() => {
      const [left, right] = [generatedSide(random, "x"), generatedSide(random, "y")];
      const rows = rowsOf(mergedTable(left, right, options("outer", { indicator: "src" })));
      const alone = (source: string): number => rows.filter((row) => row.at(-1) === source).length;
      const rightKeys = right.body.map((row) => JSON.stringify(row[0]));
      const leftKeys = left.body.map((row) => JSON.stringify(row[0]));
      assert.equal(alone("left_only"), leftKeys.filter((key) => !rightKeys.includes(key)).length, `seed ${baseSeed}`);
      assert.equal(alone("right_only"), rightKeys.filter((key) => !leftKeys.includes(key)).length, `seed ${baseSeed}`);
    });
  });
});

const SHEET_CELLS: StoredCellValue[] = [1, 2, "a", "", "v", "=NA()"];
const SHEET_NAMES: StoredCellValue[] = ["id", "k", "v", "x", ""];
const FORMULA_KEYS = ['"id"', "1", '{"id","k"}', "", "NA()"];
const FORMULA_HOWS = ["", '"left"', '"OUTER"', '"right"', '"cross"', '"bad"'];
const FORMULA_SUFFIXES = ["", '{"_l","_r"}', '{"",""}'];

const SHEET_HEIGHT = 4;
const GAP = "gap";

/** Two tables of three columns (A1:C4 and E1:G4), a blank column between, headers drawn from SHEET_NAMES. */
const generatedSheet = (random: Random): StoredCellValue[][] =>
  Array.from({ length: SHEET_HEIGHT }, (_row, row) =>
    ["a", "b", "c", GAP, "e", "f", "g"].map((column) => (column === GAP ? "" : pick(random, row === 0 ? SHEET_NAMES : SHEET_CELLS))),
  );

describe(`MERGE's new arguments left out or neutral over generated sheets (seed ${baseSeed})`, () => {
  it("answers as the six-argument call does with indicator FALSE and validate many_to_many", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: ROUNDS }).forEach(() => {
      const sheet = generatedSheet(random);
      const head = `=MERGE(A1:C4,E1:G4,${pick(random, FORMULA_KEYS)},,${pick(random, FORMULA_HOWS)},${pick(random, FORMULA_SUFFIXES)}`;
      const expected = spilledBeside(`${head})`, sheet);
      [`${head},,)`, `${head},FALSE)`, `${head},0,"m:m")`, `${head},,"MANY_TO_MANY")`].forEach((formula) =>
        assert.deepEqual(spilledBeside(formula, sheet), expected, `seed ${baseSeed}: ${formula}`),
      );
    });
  });
});
