// The table readers over a range written corner to corner over most of the sheet answer at once: the
// database functions read the rows inside the sheet and count the blank records below them, the matrix
// functions meet a blank cell past the sheet (#VALUE!), AND / OR / XOR skip the blank cells there,
// SUMPRODUCT and the pairing sums visit only the places holding a cell, and
// a TRANSPOSE or SORT too large for the sheet answers #SPILL! unbuilt. Before, every cell of the range
// was listed and the calculation ran out of memory.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";

const AT_ONCE = { timeout: 10_000 };

type Rows = (string | number | boolean | null)[][];

const sheet = (name: string, rows: Rows) => ({ name, data: rows.map((row) => row.map((v) => (typeof v === "string" && v.startsWith("=") ? { v } : v))) });

const RECORDS: Rows = [
  ["k", "v"],
  ["a", 4],
  ["b", 5],
  ["a", 6],
];

/** The answer of `formula` in B1 of Sheet1, beside a database on Sheet2 and criteria on Sheet3. */
function answerOf(formula: string, criteria: Rows = [["k"], ["a"]], records: Rows = RECORDS): CellValue | undefined {
  const [first] = new SpreadsheetEngine().calculateWorkbook([
    sheet("Sheet1", [
      [1, formula],
      [2, 3],
    ]),
    sheet("Sheet2", records),
    sheet("Sheet3", criteria),
  ]);
  return first?.data[0]?.[1];
}

const DATABASE = "Sheet2!A1:XFD1048576";
const RECORDS_PAST_SHEET = 1_048_575;
/** Sheet2!A1:B99 holds three records, then blank ones in rows 5 to 99. */
const BLANK_RECORDS_TO_ROW_99 = 95;
const RECORDS_BELOW_ROW_50 = 49;

describe("a database function over a database covering most of the sheet", () => {
  it("adds, counts and averages the field over the records that meet the criteria", AT_ONCE, () => {
    assert.equal(answerOf(`=DSUM(${DATABASE},"v",Sheet3!A1:A2)`), 10);
    assert.equal(answerOf(`=DCOUNT(${DATABASE},"v",Sheet3!A1:A2)`), 2);
    assert.equal(answerOf(`=DAVERAGE(${DATABASE},2,Sheet3!A1:A2)`), 5);
    assert.equal(answerOf(`=DMAX(${DATABASE},"v",Sheet3!A1:A2)`), 6);
    assert.equal(answerOf(`=DPRODUCT(${DATABASE},"v",Sheet3!A1:A2)`), 24);
  });
  it("reads a criteria range covering most of the sheet: its blank rows let every record through", AT_ONCE, () => {
    assert.equal(answerOf(`=DSUM(${DATABASE},"v",Sheet3!A1:XFD1048576)`), 15);
    assert.equal(answerOf(`=DCOUNTA(${DATABASE},"k",Sheet3!A1:XFD1048576)`), 3);
  });
  it("counts the blank records past the sheet when the field is left out and a blank record matches", AT_ONCE, () => {
    assert.equal(answerOf(`=DCOUNT(${DATABASE},,Sheet3!A1:A2)`), 2);
    assert.equal(answerOf(`=DCOUNT(${DATABASE},,Sheet3!A1:A2)`, [["k"], [""]]), RECORDS_PAST_SHEET);
    assert.equal(answerOf(`=DCOUNT(${DATABASE},,Sheet3!A1:A2)`, [["k"], ["<>a"]]), RECORDS_PAST_SHEET - 2);
  });
  it("DGET finds the blank records past the sheet among the matches", AT_ONCE, () => {
    assert.equal(answerOf(`=DGET(${DATABASE},"v",Sheet3!A1:A2)`, [["k"], ["b"]]), 5);
    assert.equal(answerOf(`=DGET(${DATABASE},"v",Sheet3!A1:A2)`, [["k"], ["<>a"]]), "#NUM!");
    assert.equal(answerOf(`=DGET(${DATABASE},"v",Sheet3!A1:A2)`, [["k"], ["c"]]), "#VALUE!");
  });
  it("names a field by a column number past the sheet's data", AT_ONCE, () => {
    assert.equal(answerOf(`=DCOUNTA(${DATABASE},16384,Sheet3!A1:A2)`), 0);
    assert.equal(answerOf(`=DSUM(${DATABASE},16385,Sheet3!A1:A2)`), "#VALUE!");
  });
  it("answers #VALUE! for a database or criteria range wholly past the sheet with no record row", AT_ONCE, () => {
    assert.equal(answerOf(`=DSUM(Sheet2!A9:XFD9,"v",Sheet3!A1:A2)`), "#VALUE!");
    assert.equal(answerOf(`=DSUM(Sheet2!A1:B9,"v",Sheet3!A1:XFD1)`), "#VALUE!");
  });
  it("tests a computed criteria on every record, the blank ones past the data included", AT_ONCE, () => {
    const computed: Rows = [["x"], ["=Sheet2!B2>4"]];
    assert.equal(answerOf(`=DSUM(Sheet2!A1:B99,"v",Sheet3!A1:A2)`, computed), 11);
    assert.equal(answerOf(`=DCOUNT(Sheet2!A1:B99,,Sheet3!A1:A2)`, computed), 2);
    assert.equal(answerOf(`=DCOUNT(Sheet2!A1:B99,,Sheet3!A1:A2)`, [["x"], ["=Sheet2!B2<1"]]), BLANK_RECORDS_TO_ROW_99);
    assert.equal(answerOf(`=DCOUNT(Sheet2!A1:B99,,Sheet3!A1:A2)`, [["x"], ["=ROW(Sheet2!B2)>50"]]), RECORDS_BELOW_ROW_50);
  });
  it("still finds a loop through the formula's own cell", AT_ONCE, () => assert.equal(answerOf(`=DSUM(Sheet1!A1:XFD1048576,1,Sheet3!A1:A2)`), "#REF!"));
});

describe("a matrix function over a range covering most of the sheet", () => {
  it("is #VALUE!: a cell past the sheet is blank", AT_ONCE, () => {
    assert.equal(answerOf(`=MMULT(Sheet2!B2:XFD1048576,1)`), "#VALUE!");
    assert.equal(answerOf(`=MDETERM(Sheet2!B2:XFD1048576)`), "#VALUE!");
    assert.equal(answerOf(`=MINVERSE(Sheet2!B2:XFD1048576)`), "#VALUE!");
  });
  it("answers an error cell inside the sheet first", AT_ONCE, () =>
    assert.equal(answerOf(`=MDETERM(Sheet2!B2:XFD1048576)`, undefined, [["k"], [1, "=NA()"]]), "#N/A"),
  );
});

describe("AND, OR and XOR over a range covering most of the sheet", () => {
  it("read the logical values and numbers inside the sheet", AT_ONCE, () => {
    const logical: Rows = [
      [true, 0],
      [null, true],
    ];
    assert.equal(answerOf("=AND(Sheet2!A1:XFD1048576)", undefined, logical), false);
    assert.equal(answerOf("=OR(Sheet2!A1:XFD1048576)", undefined, logical), true);
    assert.equal(answerOf("=XOR(Sheet2!A1:XFD1048576)", undefined, logical), false);
  });
  it("answer #VALUE! when the range holds no such value", AT_ONCE, () =>
    assert.equal(answerOf("=AND(Sheet2!A1:XFD1048576)", undefined, [["k"], ["a"]]), "#VALUE!"),
  );
});

describe("TRANSPOSE and SORT too large for the sheet", () => {
  it("answer #SPILL! without building the table", AT_ONCE, () => {
    assert.equal(answerOf("=TRANSPOSE(Sheet2!C2:XFD1048576)"), "#SPILL!");
    assert.equal(answerOf("=SORT(Sheet2!C1:XFD1048576)"), "#SPILL!");
  });
  it("SORT answers its arguments' errors first", AT_ONCE, () => {
    assert.equal(answerOf("=SORT(Sheet2!C1:XFD1048576,99999)"), "#VALUE!");
    assert.equal(answerOf("=SORT(Sheet2!C1:XFD1048576,1,2)"), "#VALUE!");
    assert.equal(answerOf("=SORT(Sheet2!C1:XFD1048576,1/0)"), "#DIV/0!");
    assert.equal(answerOf("=SORT(Nowhere!C1:XFD1048576)"), "#REF!");
  });
  it("still finds a loop through the formula's own cell", AT_ONCE, () => {
    assert.equal(answerOf("=TRANSPOSE(A1:XFD1048576)"), "#REF!");
    assert.equal(answerOf("=SORT(A1:XFD1048576)"), "#REF!");
  });
  it("a small TRANSPOSE past the sheet's right edge is #SPILL! as before", AT_ONCE, () => {
    const [first] = new SpreadsheetEngine().calculateWorkbook([
      { name: "Sheet1", data: [[1, 2, 3, 4, ...Array.from({ length: 16_378 }, () => null), { v: "=TRANSPOSE(A1:A4)" }], [5]] },
    ]);
    assert.equal(first?.data[0]?.[16_382], "#SPILL!");
  });
  it("a wide TRANSPOSE that fits once turned spills", AT_ONCE, () => {
    const [first] = new SpreadsheetEngine().calculateWorkbook([
      { name: "Sheet1", data: [[null, { v: "=TRANSPOSE(Sheet2!A1:XFD2)" }]] },
      sheet("Sheet2", [[1, 2], [3]]),
    ]);
    assert.deepEqual(
      [first?.data[0]?.slice(1, 3), first?.data[1]?.slice(1, 3)],
      [
        [1, 3],
        [2, 0],
      ],
    );
  });
  it("a TRANSPOSE nested in a function is not asked about the sheet's room", AT_ONCE, () => assert.equal(answerOf("=ROWS(TRANSPOSE(Sheet2!A1:B3))"), 2));
});

describe("SUMPRODUCT over a range covering most of the sheet", () => {
  it("adds the products of the cells inside the sheet: a place past it is blank, a product of 0", AT_ONCE, () => {
    assert.equal(answerOf("=SUMPRODUCT(Sheet2!B2:XFD1048576,Sheet2!B2:XFD1048576)"), 77);
    assert.equal(answerOf("=SUMPRODUCT(Sheet2!A1:XFD1048576)"), 15);
    assert.equal(answerOf("=SUMPRODUCT(Sheet2!B2:B1048576,B2:B1048576)"), 12);
  });
  it("answers #VALUE! for tables of different shapes before reading an error cell", AT_ONCE, () => {
    assert.equal(answerOf("=SUMPRODUCT(Sheet2!A1:XFD1048576,Sheet2!A1:XFD1048575)"), "#VALUE!");
    assert.equal(answerOf("=SUMPRODUCT(Sheet2!B2:B1048576,Sheet2!B2:B4*2)"), "#VALUE!");
    assert.equal(answerOf("=SUMPRODUCT(Sheet2!A1:XFD1048576,Sheet2!B1:XFD1048576)", undefined, [["k"], ["=1/0"]]), "#VALUE!");
  });
  it("answers the first error cell inside the sheet", AT_ONCE, () =>
    assert.equal(answerOf("=SUMPRODUCT(Sheet2!A1:XFD1048576)", undefined, [["k"], [1, "=1/0"]]), "#DIV/0!"),
  );
  it("still finds a loop through the formula's own cell", AT_ONCE, () => assert.equal(answerOf("=SUMPRODUCT(A1:XFD1048576)"), "#REF!"));
});

describe("SUMX2MY2, SUMX2PY2 and SUMXMY2 over a range covering most of the sheet", () => {
  it("add over the pairs with a number on both sides, paired by place in reading order", AT_ONCE, () => {
    assert.equal(answerOf("=SUMX2PY2(Sheet2!B2:XFD1048576,Sheet2!B2:XFD1048576)"), 154);
    assert.equal(answerOf("=SUMXMY2(Sheet2!B1:B1048576,Sheet2!C1:C1048576)"), 0);
    assert.equal(answerOf("=SUMX2MY2(Sheet2!B1:C1048576,Sheet2!B1:E524288)"), 9);
  });
  it("answer an error cell first, then #N/A for arrays of different sizes", AT_ONCE, () => {
    assert.equal(answerOf("=SUMXMY2(Sheet2!A1:XFD1048576,Sheet2!A1:A5)", undefined, [["k"], ["=1/0"]]), "#DIV/0!");
    assert.equal(answerOf("=SUMXMY2(Sheet2!A1:XFD1048576,Sheet2!A1:A5)"), "#N/A");
  });
});
