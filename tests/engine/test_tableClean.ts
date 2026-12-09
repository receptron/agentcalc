// DROPNA and DUPLICATED: each rule both ways, their arguments on a sheet, and properties that hold for
// any table. pandas' own answers are in test_tableCleanReference.ts. Rerun a generated case with
// TABLE_CLEAN_SEED=<seed>.
//
// The issue's example, from pandas 3.0.5:
//   python3 -c "import pandas as pd; df=pd.DataFrame({'k':['a','b',None,'a'],'v':[1,None,3,1]});
//     print(df.dropna().values.tolist(), df.duplicated().tolist())"
// prints [['a', 1.0], ['a', 1.0]] [False, False, False, True].

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { KEEP_CHOICES, MISSING_HOWS, duplicatedFlags, isMissingHow, withoutDuplicates, withoutMissing } from "../../src/engine/functions/table-reshape-math.ts";
import { CALC_ERROR, NA_ERROR, DIV_ZERO_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellArray, CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const ISSUE_TABLE: StoredCellValue[][] = [
  ["a", 1],
  ["b", ""],
  ["", 3],
  ["a", 1],
];
const BOTH = [0, 1];

describe("DROPNA", () => {
  it("answers the issue's pandas dropna: rows with a blank anywhere are dropped", () => {
    assert.deepEqual(withoutMissing(ISSUE_TABLE, BOTH, "any"), [
      ["a", 1],
      ["a", 1],
    ]);
    assert.deepEqual(spilledBeside("=DROPNA(A1:B4)", ISSUE_TABLE), [
      ["a", 1],
      ["a", 1],
    ]);
  });

  it('drops a row with "all" only when every chosen cell is missing', () => {
    const rows: CellArray = [
      ["", ""],
      ["x", ""],
      ["", 2],
    ];
    assert.deepEqual(withoutMissing(rows, BOTH, "all"), [
      ["x", ""],
      ["", 2],
    ]);
    assert.deepEqual(withoutMissing(rows, [1], "all"), [["", 2]]);
    assert.deepEqual(withoutMissing(rows, [0], "any"), [["x", ""]]);
  });

  it("reads #N/A as missing, as FILLNA does, and keeps a row holding another error or a zero, FALSE or space", () => {
    const rows: CellArray = [[NA_ERROR], [DIV_ZERO_ERROR], [0], [false], [" "]];
    assert.deepEqual(withoutMissing(rows, [0], "any"), [[DIV_ZERO_ERROR], [0], [false], [" "]]);
  });

  it("answers #CALC! when no row is kept, or the header alone", () => {
    assert.deepEqual(withoutMissing([[""], [NA_ERROR]], [0], "any"), CALC_ERROR);
    assert.deepEqual(spilledBeside("=DROPNA(A1:B3,,,TRUE)", [["k", "v"], ...ISSUE_TABLE.slice(1, 3)]), [["k", "v"]]);
    assert.deepEqual(spilledBeside("=DROPNA(A1:A2)", [[""], ["=NA()"]]), [["#CALC!"]]);
  });

  it("reads columns, how in any case, and has_header from a sheet", () => {
    assert.deepEqual(spilledBeside('=DROPNA(A1:B5,{2},"ALL",TRUE)', [["k", "v"], ...ISSUE_TABLE]), [
      ["k", "v"],
      ["a", 1],
      ["", 3],
      ["a", 1],
    ]);
    assert.deepEqual(spilledBeside("=DROPNA(A1:B4,1)", ISSUE_TABLE), [
      ["a", 1],
      ["b", ""],
      ["a", 1],
    ]);
  });

  it("is #VALUE! for a column outside the table or not whole, and an unknown how", () => {
    ["=DROPNA(A1:B4,3)", "=DROPNA(A1:B4,0)", "=DROPNA(A1:B4,1.5)", '=DROPNA(A1:B4,,"some")', "=DROPNA(A1:B4,,TRUE)"].forEach((formula) =>
      assert.deepEqual(spilledBeside(formula, ISSUE_TABLE), [["#VALUE!"]], formula),
    );
    assert.deepEqual(spilledBeside("=DROPNA(A1:B4,,1/0)", ISSUE_TABLE), [["#DIV/0!"]]);
  });

  it("knows only any and all", () => {
    assert.deepEqual(MISSING_HOWS, ["any", "all"]);
    assert.ok(isMissingHow("all") && !isMissingHow("ALL") && !isMissingHow(""));
  });
});

describe("DUPLICATED", () => {
  it("answers the issue's pandas duplicated, and keep last and none", () => {
    assert.deepEqual(duplicatedFlags(ISSUE_TABLE, BOTH, "first"), [false, false, false, true]);
    assert.deepEqual(duplicatedFlags(ISSUE_TABLE, BOTH, "last"), [true, false, false, false]);
    assert.deepEqual(duplicatedFlags(ISSUE_TABLE, BOTH, "none"), [true, false, false, true]);
    assert.deepEqual(spilledBeside("=DUPLICATED(A1:B4)", ISSUE_TABLE), [[false], [false], [false], [true]]);
  });

  it("compares as DROPDUPLICATES: text by its exact characters, a number apart from text, blanks equal", () => {
    assert.deepEqual(duplicatedFlags([["A"], ["a"], [1], ["1"], [""], [""], [true], [1]], [0], "first"), [
      false,
      false,
      false,
      false,
      false,
      true,
      false,
      true,
    ]);
  });

  it("reads columns and keep from a sheet, FALSE as none", () => {
    assert.deepEqual(spilledBeside('=DUPLICATED(A1:B4,{1},"LAST")', ISSUE_TABLE), [[true], [false], [false], [false]]);
    assert.deepEqual(spilledBeside("=DUPLICATED(A1:B4,1,FALSE)", ISSUE_TABLE), [[true], [false], [false], [true]]);
  });

  it("is #VALUE! for a column outside the table and an unknown keep", () => {
    ["=DUPLICATED(A1:B4,3)", '=DUPLICATED(A1:B4,,"all")', "=DUPLICATED(A1:B4,,TRUE)"].forEach((formula) =>
      assert.deepEqual(spilledBeside(formula, ISSUE_TABLE), [["#VALUE!"]], formula),
    );
  });

  it("selects the duplicate rows with FILTER", () => {
    const rows: StoredCellValue[][] = [
      ["a", 1],
      ["b", 2],
      ["a", 1],
    ];
    assert.deepEqual(spilledBeside("=FILTER(A1:B3,DUPLICATED(A1:B3))", rows), [["a", 1]]);
  });
});

const baseSeed = Number(process.env["TABLE_CLEAN_SEED"] ?? Date.now() % 1_000_000);
const CASES = 200;
const SHEET_CASES = 40;
const TALLEST = 10;
const WIDEST = 4;
const HALF = 0.5;

function generatedTable<Cell extends CellValue>(random: () => number, pool: readonly [Cell, ...Cell[]]): Cell[][] {
  const [height, width] = [1 + Math.floor(random() * TALLEST), 1 + Math.floor(random() * WIDEST)];
  const cell = (): Cell => pool[Math.floor(random() * pool.length)] ?? pool[0];
  return Array.from({ length: height }, () => Array.from({ length: width }, cell));
}

/** A non-empty choice of 0-based columns of a table `width` wide. */
function generatedColumns(random: () => number, width: number): number[] {
  const picked = Array.from({ length: width }, (_, column) => column).filter(() => random() < HALF);
  return picked.length > 0 ? picked : [0];
}

const isMissingCell = (cell: CellValue | undefined): boolean => cell === "" || cell === NA_ERROR;
const orEmpty = (kept: CellArray): CellArray | typeof CALC_ERROR => (kept.length === 0 ? CALC_ERROR : kept);

const pick = <T>(random: () => number, choices: readonly T[]): T => choices[Math.floor(random() * choices.length)] ?? choices[0];

describe(`for generated tables (seed ${baseSeed})`, () => {
  it("DROPDUPLICATES keeps exactly the rows DUPLICATED does not flag", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const rows = generatedTable<CellValue>(random, [1, 2, "a", "A", "", true, NA_ERROR]);
      const [columns, keep] = [generatedColumns(random, rows[0]?.length ?? 1), pick(random, KEEP_CHOICES)];
      const flags = duplicatedFlags(rows, columns, keep);
      assert.deepEqual(withoutDuplicates(rows, columns, keep), orEmpty(rows.filter((_row, index) => !flags[index])), `seed ${baseSeed}`);
    });
  });

  it("DROPNA keeps rows in order: any keeps those with no missing cell, all those with one present", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: CASES }).forEach(() => {
      const rows = generatedTable<CellValue>(random, [1, "a", "", "", NA_ERROR, DIV_ZERO_ERROR, 0]);
      const columns = generatedColumns(random, rows[0]?.length ?? 1);
      const present = (row: readonly CellValue[]): boolean[] => columns.map((column) => !isMissingCell(row[column]));
      assert.deepEqual(withoutMissing(rows, columns, "any"), orEmpty(rows.filter((row) => present(row).every(Boolean))), `seed ${baseSeed}`);
      assert.deepEqual(withoutMissing(rows, columns, "all"), orEmpty(rows.filter((row) => present(row).includes(true))), `seed ${baseSeed}`);
    });
  });

  it("on a sheet, DROPDUPLICATES(t) is FILTER(t, NOT(DUPLICATED(t))) for every keep", () => {
    const random = seededRandom(baseSeed + 2);
    Array.from({ length: SHEET_CASES }).forEach(() => {
      const rows = generatedTable<StoredCellValue>(random, [1, 2, "a", "A"]);
      const corner = `${String.fromCharCode("A".charCodeAt(0) + (rows[0]?.length ?? 1) - 1)}${rows.length}`;
      const keep = pick(random, KEEP_CHOICES);
      const viaFilter = spilledBeside(`=FILTER(A1:${corner},NOT(DUPLICATED(A1:${corner},,"${keep}")))`, rows);
      assert.deepEqual(spilledBeside(`=DROPDUPLICATES(A1:${corner},,"${keep}")`, rows), viaFilter, `seed ${baseSeed}`);
    });
  });
});
