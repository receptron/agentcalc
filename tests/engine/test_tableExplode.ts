// EXPLODE: its rule both ways, its arguments on a sheet, and properties that hold for any table. pandas'
// own answers over generated tables are in test_tableExplodeReference.ts. Rerun a generated case with
// TABLE_EXPLODE_SEED=<seed>.
//
// The issue's example, from pandas 3.0.5:
//   python3 -c "import pandas as pd; df=pd.DataFrame({'id':[1,2,3,4,5],'tags':['a;b;c',None,'','a;;b',7]},dtype=object);
//     print(df.assign(tags=df['tags'].str.split(';')).explode('tags').values.tolist());
//     print(pd.Series([[]],dtype=object).explode().tolist(), pd.Series([7],dtype=object).explode().tolist())"
// prints [[1, 'a'], [1, 'b'], [1, 'c'], [2, nan], [3, ''], [4, 'a'], [4, ''], [4, 'b'], [5, nan]] [nan] [7]:
// str.split turns the number 7 into NaN, where explode alone keeps it, as EXPLODE keeps it.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { exploded, explodedItems } from "../../src/engine/functions/table-reshape-math.ts";
import { pieces } from "../../src/engine/functions/text-split-math.ts";
import { DIV_ZERO_ERROR, NA_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellArray, CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const bySemicolon = (ignoreEmpty: boolean) => (text: string) => pieces(text, [";"], { ignoreEmpty, ignoreCase: false });

const explodedOn = (rows: CellArray, column: number, ignoreEmpty = false): CellArray =>
  exploded(
    rows,
    column,
    rows.map((row) => explodedItems(row[column] ?? "", bySemicolon(ignoreEmpty))),
  );

const ISSUE_TABLE: CellArray = [
  [1, "a;b;c"],
  [2, ""],
  [4, "a;;b"],
  [5, 7],
];

describe("EXPLODE's rule", () => {
  it("answers pandas' str.split then explode: other cells repeated, an empty item kept, a blank one row", () => {
    assert.deepEqual(explodedOn(ISSUE_TABLE, 1), [
      [1, "a"],
      [1, "b"],
      [1, "c"],
      [2, ""],
      [4, "a"],
      [4, ""],
      [4, "b"],
      [5, 7],
    ]);
  });

  it("keeps a number, a logical and an error whole, as explode keeps a scalar", () => {
    [7, true, false, NA_ERROR, DIV_ZERO_ERROR].forEach((cell) => assert.deepEqual(explodedItems(cell, bySemicolon(false)), [cell]));
  });

  it("drops empty items with ignore_empty, a cell left with none keeping its row with a blank", () => {
    assert.deepEqual(explodedItems("a;;b;", bySemicolon(true)), ["a", "b"]);
    assert.deepEqual(explodedItems(";;", bySemicolon(true)), [""]);
    assert.deepEqual(explodedItems("", bySemicolon(true)), [""]);
    assert.deepEqual(explodedItems(";;", bySemicolon(false)), ["", "", ""]);
  });

  it("explodes any column, the cells either side repeated", () => {
    assert.deepEqual(explodedOn([["x;y", "k", 1]], 0), [
      ["x", "k", 1],
      ["y", "k", 1],
    ]);
    assert.deepEqual(explodedOn([[1, "k", "東京;大阪"]], 2), [
      [1, "k", "東京"],
      [1, "k", "大阪"],
    ]);
  });
});

const TABLE: StoredCellValue[][] = [
  ["id", "tags"],
  [1, "a; b"],
  [2, ""],
  [3, "c"],
];

describe("EXPLODE on a sheet", () => {
  it("explodes by column number, the header kept above with has_header", () => {
    assert.deepEqual(spilledBeside('=EXPLODE(A1:B4,2,"; ",TRUE)', TABLE), [
      ["id", "tags"],
      [1, "a"],
      [1, "b"],
      [2, ""],
      [3, "c"],
    ]);
  });

  it("keeps a header holding the delimiter whole with has_header, and splits it as a row without", () => {
    const rows: StoredCellValue[][] = [
      ["id", "a;b"],
      [1, "x;y"],
    ];
    assert.deepEqual(spilledBeside('=EXPLODE(A1:B2,2,";",TRUE)', rows), [
      ["id", "a;b"],
      [1, "x"],
      [1, "y"],
    ]);
    assert.deepEqual(spilledBeside('=EXPLODE(A1:B2,2,";")', rows), [
      ["id", "a"],
      ["id", "b"],
      [1, "x"],
      [1, "y"],
    ]);
  });

  it("names the column by its header when there is a header row", () => {
    assert.deepEqual(spilledBeside('=EXPLODE(A1:B4,"tags","; ",TRUE)', TABLE), spilledBeside('=EXPLODE(A1:B4,2,"; ",TRUE)', TABLE));
  });

  it("reads several delimiters as TEXTSPLIT reads them", () => {
    assert.deepEqual(spilledBeside('=EXPLODE(A1:B1,2,{";","|"})', [[1, "a;b|c"]]), [
      [1, "a"],
      [1, "b"],
      [1, "c"],
    ]);
  });

  it("drops empty items with ignore_empty", () => {
    assert.deepEqual(spilledBeside('=EXPLODE(A1:B1,2,";",FALSE,TRUE)', [[1, ";a;;b;"]]), [
      [1, "a"],
      [1, "b"],
    ]);
  });
});

describe("EXPLODE on a sheet", () => {
  it("is #VALUE! for a column outside the table or not whole, an unknown or repeated header, and no or an empty delimiter", () => {
    const repeated: StoredCellValue[][] = [
      ["k", "k"],
      ["a;b", 1],
    ];
    [
      ['=EXPLODE(A1:B4,0,";")', TABLE],
      ['=EXPLODE(A1:B4,3,";")', TABLE],
      ['=EXPLODE(A1:B4,1.5,";")', TABLE],
      ['=EXPLODE(A1:B4,"tags",";")', TABLE],
      ['=EXPLODE(A1:B4,"nope",";",TRUE)', TABLE],
      ['=EXPLODE(A1:B2,"k",";",TRUE)', repeated],
      ['=EXPLODE(A1:B4,2,"")', TABLE],
      ['=EXPLODE(A1:B4,2,{";",""})', TABLE],
      ["=EXPLODE(A1:B4,2,)", TABLE],
    ].forEach(([formula, rows]) => assert.deepEqual(spilledBeside(String(formula), Array.isArray(rows) ? rows : []), [["#VALUE!"]], String(formula)));
  });

  it("answers an argument's error", () => {
    assert.deepEqual(spilledBeside('=EXPLODE(A1:B4,1/0,";")', TABLE), [["#DIV/0!"]]);
    assert.deepEqual(spilledBeside("=EXPLODE(A1:B4,2,NA())", TABLE), [["#N/A"]]);
    assert.deepEqual(spilledBeside('=EXPLODE(A1:B4,2,";",1/0)', TABLE), [["#DIV/0!"]]);
  });

  it("is #NUM! when the answer would not fit the sheet", () => {
    const LONG_LIST = 30_000;
    const ROWS = 20;
    const rows: StoredCellValue[][] = Array.from({ length: ROWS }, (_, row) => [row, ";".repeat(LONG_LIST)]);
    assert.deepEqual(spilledBeside(`=EXPLODE(A1:B${ROWS},2,";")`, rows), [["#NUM!"]]);
  });
});

const baseSeed = Number(process.env["TABLE_EXPLODE_SEED"] ?? Date.now() % 1_000_000);
const CASES = 300;
const TALLEST = 8;
const WIDEST = 4;
const LONGEST_LIST = 5;
const ITEMS = ["a", "b", "", "東京", "x y"];
const SCALARS: CellValue[] = [1, 2.5, true, NA_ERROR];
const SCALAR_SHARE = 0.2;

/** A cell of the exploded column: a delimited list, sometimes a number, logical or error. */
const listCell = (random: () => number): CellValue =>
  random() < SCALAR_SHARE
    ? (SCALARS[Math.floor(random() * SCALARS.length)] ?? 1)
    : Array.from({ length: 1 + Math.floor(random() * LONGEST_LIST) }, () => ITEMS[Math.floor(random() * ITEMS.length)] ?? "").join(";");

/** A table of two columns or more, its other cells naming their row so each exploded row traces back to it. */
function generatedTable(random: () => number): { rows: CellArray; column: number } {
  const [height, width] = [1 + Math.floor(random() * TALLEST), 2 + Math.floor(random() * (WIDEST - 1))];
  const column = Math.floor(random() * width);
  const rows = Array.from({ length: height }, (_, row) =>
    Array.from({ length: width }, (_cell, at): CellValue => (at === column ? listCell(random) : `r${row}c${at}`)),
  );
  return { rows, column };
}

/** The exploded rows grouped back by the source row their other cells came from. */
const groupsOf = (out: CellArray, rows: CellArray, column: number): CellValue[][] =>
  rows.map((row) => out.filter((outRow) => outRow.every((cell, at) => at === column || cell === row[at])).map((outRow) => outRow[column] ?? ""));

describe(`EXPLODE over generated tables (seed ${baseSeed})`, () => {
  it("each row's items join back to its cell, its other cells repeat, and the order holds", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const { rows, column } = generatedTable(random);
      const groups = groupsOf(explodedOn(rows, column), rows, column);
      rows.forEach((row, index) => {
        const cell = row[column] ?? "";
        const items = groups[index] ?? [];
        assert.deepEqual(typeof cell === "string" ? items.join(";") : items, typeof cell === "string" ? cell : [cell], `seed ${baseSeed}`);
      });
      assert.equal(explodedOn(rows, column).length, groups.flat().length, `seed ${baseSeed}`);
    });
  });

  it("ignore_empty answers the same rows without their empty items, a row left with none as one blank", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: CASES }).forEach(() => {
      const { rows, column } = generatedTable(random);
      const kept = groupsOf(explodedOn(rows, column), rows, column).map((items) => {
        const nonEmpty = items.filter((item) => item !== "");
        return nonEmpty.length === 0 ? [""] : nonEmpty;
      });
      assert.deepEqual(groupsOf(explodedOn(rows, column, true), rows, column), kept, `seed ${baseSeed}`);
    });
  });
});
