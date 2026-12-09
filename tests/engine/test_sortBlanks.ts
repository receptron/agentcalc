// SORT and SORTBY put a blank cell of a range after every value, errors included, in either order, and
// show it as 0 (#787): `SORT(A1:A3)` with A2 blank is {1;2;0}, as Excel records. A formula's empty text
// is not blank. The generated check: over sheets of blanks, empty text, numbers, text, logicals and
// errors, SORT and SORTBY spill the rows stably ordered by their keys, a blank key cell last. Rerun with
// SORT_BLANKS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { blankCellsOf, blankOrder, transposedFlags } from "../../src/engine/functions/sortBlanks.ts";
import { compareForSort, sortTable, sortTableBy } from "../../src/engine/functions/array-functions-math.ts";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NA_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const ASCENDING = 1;
const DESCENDING = -1;

describe("blankCellsOf", () => {
  it("marks a cell read as empty, not a formula's empty text", () => {
    assert.deepEqual(blankCellsOf({ values: [1, "", "", "a", 0, false], emptyText: new Set([2]) }), [false, true, false, false, false, false]);
  });
  it("marks nothing in an empty read", () => assert.deepEqual(blankCellsOf({ values: [], emptyText: new Set() }), []));
  it("leaves a place holding a formula or a spill unmarked", () => {
    assert.deepEqual(
      blankCellsOf({ values: ["", "", 1], emptyText: new Set() }, (place) => place === 0),
      [false, true, false],
    );
  });
  it("leaves an error and a space-free text alone", () => {
    assert.deepEqual(blankCellsOf({ values: [NA_ERROR, " ", "x"], emptyText: new Set() }), [false, false, false]);
  });
});

describe("blankOrder", () => {
  it("puts a blank after any other cell and leaves two alike to their values", () => {
    assert.equal(blankOrder(true, false), 1);
    assert.equal(blankOrder(false, true), -1);
    assert.equal(blankOrder(true, true), 0);
    assert.equal(blankOrder(false, false), 0);
  });
});

describe("transposedFlags", () => {
  it("turns rows into columns", () => assert.deepEqual(transposedFlags([[true, false, false]]), [[true], [false], [false]]));
  it("reads a short row's missing flag as false", () =>
    assert.deepEqual(transposedFlags([[true], [false, true]]), [
      [true, false],
      [false, true],
    ]));
  it("answers no columns for no rows", () => assert.deepEqual(transposedFlags([]), []));
});

describe("sortTable with blank cells", () => {
  const column = [[2], [0], [1], [NA_ERROR]];
  const blanks = [[false], [true], [false], [false]];
  it("puts a blank last, after an error, ascending", () => assert.deepEqual(sortTable(column, [1], [ASCENDING], false, blanks), [[1], [2], [NA_ERROR], [0]]));
  it("puts a blank last descending too", () => assert.deepEqual(sortTable(column, [1], [DESCENDING], false, blanks), [[2], [1], [NA_ERROR], [0]]));
  it("sorts a blank as the 0 it shows when no cell is marked", () => assert.deepEqual(sortTable(column, [1], [ASCENDING], false), [[0], [1], [2], [NA_ERROR]]));
  it("orders blank keys by the next key", () => {
    const table = [
      [0, "b"],
      [1, "z"],
      [0, "a"],
    ];
    const marks = [
      [true, false],
      [false, false],
      [true, false],
    ];
    assert.deepEqual(sortTable(table, [1, 2], [ASCENDING], false, marks), [
      [1, "z"],
      [0, "a"],
      [0, "b"],
    ]);
  });
  it("reads only the key column's blankness", () => {
    assert.deepEqual(
      sortTable(
        [
          [2, 0],
          [1, 0],
        ],
        [1],
        [ASCENDING],
        false,
        [
          [false, true],
          [false, true],
        ],
      ),
      [
        [1, 0],
        [2, 0],
      ],
    );
  });
  it("sorts columns by a row's blankness when by_col", () => {
    assert.deepEqual(sortTable([[2, 0, 1]], [1], [ASCENDING], true, [[false, true, false]]), [[1, 2, 0]]);
  });
  it("ignores marks for rows the table does not have", () => assert.deepEqual(sortTable([[2], [1]], [1], [ASCENDING], false, [[false]]), [[1], [2]]));
});

describe("sortTableBy with blank cells", () => {
  it("puts a row whose key is blank last", () => {
    assert.deepEqual(sortTableBy([["a"], ["b"], ["c"]], [{ table: [[0], [-1], [1]], order: DESCENDING, blankRows: [[true], [false], [false]] }]), [
      ["c"],
      ["b"],
      ["a"],
    ]);
  });
  it("puts a column whose key is blank last", () => {
    assert.deepEqual(sortTableBy([["a", "b", "c"]], [{ table: [[0, 2, 1]], order: ASCENDING, blankRows: [[true, false, false]] }]), [["c", "b", "a"]]);
  });
});

const keyRows = (first: Written, last: Written): { v: Written }[][] => [[{ v: first }], [{ v: "" }], [{ v: last }]];
const tableRows = (formula: string): { v: Written }[][] => [[{ v: "a" }, { v: formula }], [{ v: "b" }], [{ v: "c" }]];

describe("SORT over cells that only read as empty", () => {
  it("does not move a cell a table spilled into, which keeps its old reading", () => {
    assert.deepEqual(spilled([['=HSTACK(2,"","a")', "", ""]], "=SORT(A1:C1,1,1,TRUE)", 1, COLUMNS), [[0, 2, "a"]]);
  });
  it("tells a spill from a blank on another sheet", () => {
    const [spilledKeys, blankKeys] = ["=SORTBY(A1:A3,Keys!A1:A3)", "=SORTBY(A1:A3,Plain!A1:A3)"].map((formula) => {
      const sheets = [
        { name: "S", data: tableRows(formula) },
        { name: "Keys", data: keyRows('=VSTACK(2,"",1)', "") },
        { name: "Plain", data: keyRows(2, 1) },
      ];
      return new SpreadsheetEngine().calculateWorkbook(sheets)[0]?.data.map((row) => row[1]);
    });
    assert.deepEqual(spilledKeys, ["b", "c", "a"]);
    assert.deepEqual(blankKeys, ["c", "a", "b"]);
  });
  it("sorts a formula's empty text as text, a blank last", () => {
    assert.deepEqual(spilled([[2], ['=IF(TRUE,"")'], [""], ["a"]], "=SORT(A1:A4)", 4, 1), [[2], [""], ["a"], [0]]);
  });
});

describe("blank cells sorted, against Excel's recorded answers", () => {
  recordedCases("blank-sorts-last-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

// ---- generated: sheets of mixed cells, SORT and SORTBY against a stable sort with blank keys last ----

type Written = string | number | boolean;
const WRITTEN: Written[] = ["", "", '=""', 0, 1, 2, -3, 2.5, "a", "B", true, false, "=NA()", "=1/0"];
const ROWS = 5;
const COLUMNS = 3;
const SHEET_PADDING = 6;
const SHEETS = 120;
const LETTERS = ["A", "B", "C"];

const shown = (written: Written): CellValue => {
  if (written === "") return 0;
  if (written === '=""') return "";
  if (written === "=NA()") return NA_ERROR;
  return written === "=1/0" ? DIV_ZERO_ERROR : written;
};

/** A value as the sheet displays it: an error as its code. */
const displayed = (value: CellValue): CellValue => (isSpreadsheetErrorValue(value) ? value.code : value);

interface Key {
  column: number;
  order: number;
}

/** The rows stably ordered by the keys, a blank key cell after everything, the cells as displayed. */
function expectedSort(sheet: Written[][], keys: Key[]): CellValue[][] {
  const byKeys = (left: number, right: number): number =>
    keys.reduce((decided, { column, order }) => {
      const [a, b] = [sheet[left]?.[column] ?? "", sheet[right]?.[column] ?? ""];
      return decided || blankOrder(a === "", b === "") || compareForSort(shown(a), shown(b), order);
    }, 0);
  return sheet
    .map((_, index) => index)
    .toSorted(byKeys)
    .map((index) => (sheet[index] ?? []).map((written) => displayed(shown(written))));
}

/** What `formula`, beside the sheet, spills over `height` rows and `width` columns. */
function spilled(sheet: readonly (readonly Written[])[], formula: string, height: number, width: number): CellValue[][] {
  const data = Array.from({ length: ROWS + SHEET_PADDING }, (_, row) =>
    Array.from({ length: COLUMNS + SHEET_PADDING }, (_cell, col) => ({ v: sheet[row]?.[col] ?? "" })),
  );
  const anchor = data[0]?.[COLUMNS + 1];
  if (anchor) anchor.v = formula;
  const calculated = new SpreadsheetEngine().calculate({ name: "S", data }).data;
  return Array.from({ length: height }, (_, row) => Array.from({ length: width }, (_cell, col) => calculated[row]?.[COLUMNS + 1 + col] ?? ""));
}

const generatedSheet = (random: Random): Written[][] => Array.from({ length: ROWS }, () => Array.from({ length: COLUMNS }, () => pick(random, WRITTEN)));

/** One generated call: its formula, the keys it sorts by and how wide its answer is. */
function generatedCall(random: Random): { formula: string; keys: Key[]; width: number } {
  const [first, second] = [Math.floor(random() * COLUMNS), Math.floor(random() * COLUMNS)];
  const [order, other] = [pick(random, [ASCENDING, DESCENDING]), pick(random, [ASCENDING, DESCENDING])];
  const table = `A1:C${ROWS}`;
  const keyRange = (column: number): string => `${LETTERS[column]}1:${LETTERS[column]}${ROWS}`;
  return pick(random, [
    { formula: `=SORT(${table},${first + 1},${order})`, keys: [{ column: first, order }], width: COLUMNS },
    {
      formula: `=SORT(${table},{${first + 1},${second + 1}},{${order},${other}})`,
      keys: [
        { column: first, order },
        { column: second, order: other },
      ],
      width: COLUMNS,
    },
    {
      formula: `=SORTBY(${table},${keyRange(first)},${order},${keyRange(second)},${other})`,
      keys: [
        { column: first, order },
        { column: second, order: other },
      ],
      width: COLUMNS,
    },
  ]);
}

describe("SORT and SORTBY over generated sheets with blanks", () => {
  const seed = Number(process.env["SORT_BLANKS_SEED"] ?? Date.now() % 1_000_000);
  it(`spill the rows ordered by their keys, a blank key last (seed ${seed})`, () => {
    const random = seededRandom(seed);
    Array.from({ length: SHEETS }).forEach(() => {
      const sheet = generatedSheet(random);
      const { formula, keys, width } = generatedCall(random);
      assert.deepEqual(spilled(sheet, formula, ROWS, width), expectedSort(sheet, keys), `${formula} over ${JSON.stringify(sheet)} (seed ${seed})`);
    });
  });
});
