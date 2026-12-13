// TABLE.COMPARE: each rule both ways, the formula end to end, and properties over generated versions.
// Rerun a generated case with TABLE_COMPARE_SEED=<seed>.
//
// The example is #1453's, from pandas 3.0.5:
//   python3 -c "import pandas as pd;
//     o=pd.DataFrame({'id':[1,2,3,4],'name':['Ann','Bob','Cy','Di'],'qty':[5,3,7,2]});
//     n=pd.DataFrame({'id':[1,2,4,5],'name':['Ann','Rob','Di','Ed'],'qty':[5,4,2,9]});
//     print(o.merge(n,on='id',how='outer',indicator=True)[['id','_merge']].values.tolist());
//     print(o.set_index('id').loc[[1,2,4]].compare(n.set_index('id').loc[[1,2,4]],result_names=('old','new')))"
// tests/engine/test_tableCompareReference.ts compares generated cases with pandas itself.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { MAX_TABLE_CELLS } from "../../src/engine/cellArray.ts";
import { COMPARE_HEADER, comparedTable, matchedColumns, positionHeader } from "../../src/engine/functions/table-compare-math.ts";
import { sameCell } from "../../src/engine/functions/table-compare-tolerance.ts";
import type { MergeSide } from "../../src/engine/functions/table-merge-math.ts";
import { exactIdentity } from "../../src/engine/functions/table-reshape-math.ts";
import { CALC_ERROR, NA_ERROR, NUM_ERROR, REF_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellArray, CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const side = (header: CellValue[], body: CellValue[][], keys: number[] = [0]): MergeSide => ({ header, body, keys });

const SHEET: StoredCellValue[][] = [
  ["id", "name", "qty", "", "id", "name", "qty"],
  [1, "Ann", 5, "", 1, "Ann", 5],
  [2, "Bob", 3, "", 2, "Rob", 4],
  [3, "Cy", 7, "", 4, "Di", 2],
  [4, "Di", 2, "", 5, "Ed", 9],
];

describe("TABLE.COMPARE in a sheet", () => {
  it("answers the issue's example: two changed values, a removed row and an added row", () => {
    assert.deepEqual(spilledBeside('=TABLE.COMPARE(A1:C5,E1:G5,"id")', SHEET), [
      ["id", "status", "column", "old", "new"],
      [2, "changed", "name", "Bob", "Rob"],
      [2, "changed", "qty", 3, 4],
      [3, "removed", "", "", ""],
      [5, "added", "", "", ""],
    ]);
  });
  it("reads the key as a column number, and has_header TRUE as left out", () => {
    const named = spilledBeside('=TABLE.COMPARE(A1:C5,E1:G5,"id")', SHEET);
    assert.deepEqual(spilledBeside("=TABLE.COMPARE(A1:C5,E1:G5,1)", SHEET), named);
    assert.deepEqual(spilledBeside('=TABLE.COMPARE(A1:C5,E1:G5,"id",TRUE)', SHEET), named);
  });
  it("without a header, matches columns by position and names them by number", () => {
    assert.deepEqual(spilledBeside("=TABLE.COMPARE(A2:C5,E2:G5,1,FALSE)", SHEET), [
      [2, "changed", 2, "Bob", "Rob"],
      [2, "changed", 3, 3, 4],
      [3, "removed", "", "", ""],
      [5, "added", "", "", ""],
    ]);
  });
  it("answers the header alone for equal versions, #CALC! without a header", () => {
    assert.deepEqual(spilledBeside('=TABLE.COMPARE(A1:C5,A1:C5,"id")', SHEET), [["id", "status", "column", "old", "new"]]);
    assert.deepEqual(spilledBeside("=TABLE.COMPARE(A2:C5,A2:C5,1,FALSE)", SHEET), [["#CALC!"]]);
  });
  it("names a column one version has alone once, before the rows", () => {
    assert.deepEqual(spilledBeside("=TABLE.COMPARE(A1:B5,E1:G5,1)", SHEET), [
      ["id", "status", "column", "old", "new"],
      ["", "added column", "qty", "", ""],
      [2, "changed", "name", "Bob", "Rob"],
      [3, "removed", "", "", ""],
      [5, "added", "", "", ""],
    ]);
  });
  it("matches on two keys", () => {
    assert.deepEqual(spilledBeside('=TABLE.COMPARE(A1:C5,E1:G5,{"id","name"})', SHEET), [
      ["id", "name", "status", "column", "old", "new"],
      [2, "Bob", "removed", "", "", ""],
      [2, "Rob", "added", "", "", ""],
      [3, "Cy", "removed", "", "", ""],
      [5, "Ed", "added", "", "", ""],
    ]);
  });
  it("refuses a key that is not there, text keys without a header, and a has_header that is no flag", () => {
    ['=TABLE.COMPARE(A1:C5,E1:G5,"nope")', '=TABLE.COMPARE(A2:C5,E2:G5,"id",FALSE)', "=TABLE.COMPARE(A1:C5,E1:G5,4)", "=TABLE.COMPARE(A1:C5,E1:G5,0)"].forEach(
      (formula) => assert.deepEqual(spilledBeside(formula, SHEET), [["#VALUE!"]], formula),
    );
    assert.deepEqual(spilledBeside('=TABLE.COMPARE(A1:C5,E1:G5,"id","x")', SHEET), [["#VALUE!"]]);
  });
  it("passes on an error given as the key or as has_header", () => {
    assert.deepEqual(spilledBeside("=TABLE.COMPARE(A1:C5,E1:G5,NA())", SHEET), [["#N/A"]]);
    assert.deepEqual(spilledBeside('=TABLE.COMPARE(A1:C5,E1:G5,"id",NA())', SHEET), [["#N/A"]]);
  });
});

/** A version keyed 0, 1, … with no other column. */
const counted = (count: number): MergeSide =>
  side(
    ["id"],
    Array.from({ length: count }, (_row, at) => [at]),
  );

describe("TABLE.COMPARE's rules", () => {
  it("refuses a key repeated on either side, blank keys included", () => {
    const once = side(["id", "v"], [[1, "a"]]);
    const twice = side(
      ["id", "v"],
      [
        [1, "a"],
        [1, "b"],
      ],
    );
    const blanks = side(
      ["id", "v"],
      [
        ["", "a"],
        ["", "b"],
      ],
    );
    assert.equal(comparedTable(twice, once, true), VALUE_ERROR);
    assert.equal(comparedTable(once, twice, true), VALUE_ERROR);
    assert.equal(comparedTable(blanks, once, true), VALUE_ERROR);
  });
  it("tells 1 from 1 as text and TRUE from 1; equal blanks, equal errors", () => {
    assert.ok(!sameCell(1, "1"));
    assert.ok(!sameCell(true, 1));
    assert.ok(!sameCell("a", "A"));
    assert.ok(!sameCell(0.1 + 0.2, 0.3));
    assert.ok(!sameCell("", 0));
    assert.ok(!sameCell(NA_ERROR, REF_ERROR));
    assert.ok(sameCell("", ""));
    assert.ok(sameCell(NA_ERROR, NA_ERROR));
    assert.ok(sameCell(2, 2));
  });
  it("matches value columns by name in old's order, and refuses a name a side repeats", () => {
    const old = side(["a", "id", "b", "c"], [], [1]);
    const next = side(["id", "d", "b", "a"], [], [0]);
    assert.deepEqual(matchedColumns(old, next), {
      shared: [
        [0, 3],
        [2, 2],
      ],
      removed: [3],
      added: [1],
    });
    assert.equal(matchedColumns(side(["id", "a", "a"], []), next), null);
    assert.equal(comparedTable(side(["id", "a", "a"], []), next, true), VALUE_ERROR);
  });
  it("numbers the columns of a table without a header across its widest row", () => {
    assert.deepEqual(positionHeader([[1], [1, 2, 3], []]), [1, 2, 3]);
    assert.deepEqual(positionHeader([]), []);
  });
});

describe("TABLE.COMPARE's rules", () => {
  it("compares versions with no rows: the header, or #CALC! without one", () => {
    const empty = side(["id", "v"], []);
    assert.deepEqual(comparedTable(empty, empty, true), [["id", ...COMPARE_HEADER]]);
    assert.equal(comparedTable(empty, empty, false), CALC_ERROR);
  });
  it("refuses keys that do not pair up, or none", () => {
    const one = side(["id", "v"], [[1, 2]]);
    assert.equal(comparedTable(one, { ...one, keys: [0, 1] }, true), VALUE_ERROR);
    assert.equal(comparedTable({ ...one, keys: [] }, { ...one, keys: [] }, true), VALUE_ERROR);
  });
  it("is #NUM! one row past the sheet, and answers at the sheet's edge", () => {
    const fitting = Math.floor(MAX_TABLE_CELLS / (1 + COMPARE_HEADER.length)) - 1;
    const answer = comparedTable(counted(fitting), counted(0), true);
    assert.equal(Array.isArray(answer) ? answer.length : answer, fitting + 1);
    assert.equal(comparedTable(counted(fitting + 1), counted(0), true), NUM_ERROR);
  });
});

const baseSeed = Number(process.env["TABLE_COMPARE_SEED"] ?? Date.now() % 1_000_000);
const ROUNDS = 200;
const KEYS: CellValue[] = [1, 2, 3, "1", "a", ""];
const VALUES: CellValue[] = [0, 1, "1", "", true, "x", NA_ERROR];
const NAMES: CellValue[] = ["p", "q", "r"];
const TALLEST = 6;

const distinctKeys = (random: Random): CellValue[] => [...new Set(Array.from({ length: Math.floor(random() * TALLEST) }, () => pick(random, KEYS)))];

function generatedSide(random: Random): MergeSide {
  const names = NAMES.filter(() => random() < 0.7);
  const keys = distinctKeys(random);
  return side(
    ["id", ...names],
    keys.map((key) => [key].concat(names.map(() => pick(random, VALUES)))),
  );
}

const keyText = (key: CellValue): string => exactIdentity(key);
const rowsWith = (rows: CellArray, status: string): CellArray => rows.filter((row) => row[1] === status);
const keysOf = (version: MergeSide): string[] => version.body.map((row) => keyText(row[0] ?? ""));

/** Old's matched rows with each changed value written in, on the shared columns, against new's. */
function assertChangesRebuildNew(old: MergeSide, next: MergeSide, rows: CellArray): void {
  const columns = matchedColumns(old, next);
  const newRows = new Map(next.body.map((row) => [keyText(row[0] ?? ""), row]));
  old.body.forEach((row) => {
    const partner = newRows.get(keyText(row[0] ?? ""));
    if (!partner) return;
    columns?.shared.forEach(([oldColumn, newColumn]) => {
      const change = rows.find((each) => each[1] === "changed" && keyText(each[0] ?? "") === keyText(row[0] ?? "") && each[2] === old.header[oldColumn]);
      const rebuilt = change ? change[4] : row[oldColumn];
      assert.ok(sameCell(rebuilt ?? "", partner[newColumn] ?? ""), `seed ${baseSeed}: ${String(rebuilt)} vs ${String(partner[newColumn])}`);
      if (change) assert.ok(!sameCell(change[3] ?? "", change[4] ?? ""), `seed ${baseSeed}: an equal value listed as changed`);
    });
  });
}

describe(`TABLE.COMPARE over generated versions (seed ${baseSeed})`, () => {
  it("removes exactly old's keys new lacks and adds exactly new's keys old lacks", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: ROUNDS }).forEach(() => {
      const [old, next] = [generatedSide(random), generatedSide(random)];
      const answer = comparedTable(old, next, true);
      const rows = Array.isArray(answer) ? answer.slice(1) : [];
      const [oldKeys, newKeys] = [keysOf(old), keysOf(next)];
      const statusKeys = (status: string): string[] => rowsWith(rows, status).map((row) => keyText(row[0] ?? ""));
      assert.deepEqual(statusKeys("removed").toSorted(), oldKeys.filter((key) => !newKeys.includes(key)).toSorted(), `seed ${baseSeed}`);
      assert.deepEqual(statusKeys("added").toSorted(), newKeys.filter((key) => !oldKeys.includes(key)).toSorted(), `seed ${baseSeed}`);
    });
  });
  it("lists only unequal values, and writing them into old's matched rows gives new's", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: ROUNDS }).forEach(() => {
      const [old, next] = [generatedSide(random), generatedSide(random)];
      const answer = comparedTable(old, next, true);
      assertChangesRebuildNew(old, next, Array.isArray(answer) ? answer.slice(1) : []);
    });
  });
  it("compares a version with itself as no difference", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: ROUNDS }).forEach(() => {
      const version = generatedSide(random);
      assert.deepEqual(comparedTable(version, version, true), [["id", ...COMPARE_HEADER]], `seed ${baseSeed}`);
    });
  });
});
