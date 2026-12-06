// A range written corner to corner over most of the sheet answers at once: only the cells inside the
// sheet's data (and any table spilled past it) can hold something. A function that skips blank cells
// reads those alone; a criteria or COUNTBLANK counts the blank cells past the sheet arithmetically;
// a table too large for the sheet answers #SPILL! unbuilt. Before, every one of the range's cells was
// listed first, and the calculation ran out of memory or took tens of seconds.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";

const AT_ONCE = { timeout: 10_000 };

type Rows = (string | number | null)[][];

const sheet = (name: string, rows: Rows) => ({ name, data: rows.map((row) => row.map((v) => (typeof v === "string" && v.startsWith("=") ? { v } : v))) });

/** The calculated rows of the first sheet. */
function calculated(...sheets: { name: string; data: unknown[][] }[]): CellValue[][] {
  const [first] = new SpreadsheetEngine().calculateWorkbook(sheets);
  return first?.data ?? [];
}

const SHEET_CELLS = 1_048_576 * 16_384;
const ROW_CELLS = 16_384;
const COLUMN_CELLS = 1_048_576;

const answerOf = (formula: string, others: Rows = [[4, 5], [6]]): CellValue | undefined =>
  calculated(
    sheet("Sheet1", [
      [1, formula],
      [2, 3],
    ]),
    sheet("Sheet2", others),
  )[0]?.[1];

describe("an aggregate over a range covering most of the sheet", () => {
  it("SUM(B2:XFD1048576) adds the cells holding something", AT_ONCE, () => assert.equal(answerOf("=SUM(B2:XFD1048576)"), 3));
  it("reads another sheet the same way", AT_ONCE, () => {
    assert.equal(answerOf("=SUM(Sheet2!A1:XFD1048576)"), 15);
    assert.equal(answerOf("=AVERAGE(Sheet2!A1:XFD1048576)"), 5);
    assert.equal(answerOf("=MAX(Sheet2!B1:XFD1048576)"), 5);
    assert.equal(answerOf("=COUNT(Sheet2!A1:XFD1048576)"), 3);
    assert.equal(answerOf("=COUNTA(Sheet2!A1:XFD1048576)"), 3);
  });
  it("still finds a loop through the formula's own cell", AT_ONCE, () => assert.equal(answerOf("=SUM(A1:Z1048576)"), "#REF!"));
  it("still sees an error stored far down the range", AT_ONCE, () =>
    assert.equal(answerOf("=SUM(Sheet2!A1:XFD1048576)", [[1], [], [null, "=1/0"]]), "#DIV/0!"),
  );
  it("counts a table spilled past the sheet's data", AT_ONCE, () => {
    const rows = calculated(sheet("Sheet1", [[1, "=SUM(Sheet2!A1:XFD1048576)", "=COUNTA(Sheet2!A1:XFD1048576)"]]), sheet("Sheet2", [["=SEQUENCE(3,2)"]]));
    assert.deepEqual(rows[0]?.slice(1), [21, 6]);
  });
});

describe("the smallest workbook that never finished", () => {
  it("is one cell summing the sheet below and right of it, which is blank", AT_ONCE, () =>
    assert.equal(calculated(sheet("Sheet1", [["=SUM(B2:XFD1048576)"]]))[0]?.[0], 0),
  );
});

describe("a criteria or COUNTBLANK over a range covering most of the sheet", () => {
  it("COUNTBLANK counts the area less its filled cells", AT_ONCE, () => {
    assert.equal(answerOf("=COUNTBLANK(B2:XFD1048576)"), (COLUMN_CELLS - 1) * (ROW_CELLS - 1) - 1);
    assert.equal(answerOf("=COUNTBLANK(Sheet2!A1:XFD1048576)"), SHEET_CELLS - 3);
  });
  it("COUNTIF counts the blank cells when its criteria matches a blank, and tests the filled ones", AT_ONCE, () => {
    assert.equal(answerOf('=COUNTIF(Sheet2!A1:XFD1048576,"")'), SHEET_CELLS - 3);
    assert.equal(answerOf('=COUNTIF(Sheet2!A1:XFD1048576,">4")'), 2);
    assert.equal(answerOf('=COUNTIF(Sheet2!A1:XFD1048576,"<>")'), 3);
  });
  it("SUMIF adds a value whose criteria cell is blank past the sheet's data", AT_ONCE, () => {
    assert.equal(answerOf('=SUMIF(Sheet2!A1:A1048576,"<>",Sheet2!B1:B1048576)'), 5);
    assert.equal(answerOf('=SUMIF(Sheet2!B1:XFD1048576,"",Sheet2!A1:XFC1048576)'), 11);
    assert.equal(answerOf('=AVERAGEIF(Sheet2!B1:XFD1048576,"",Sheet2!A1:XFC1048576)'), 5.5);
  });
  it("COUNTIFS counts the places blank in every range", AT_ONCE, () =>
    assert.equal(answerOf('=COUNTIFS(Sheet2!A1:XFC1048576,"",Sheet2!B1:XFD1048576,"")'), COLUMN_CELLS * (ROW_CELLS - 1) - 3),
  );
  it("SUMIFS, AVERAGEIFS and MAXIFS read the matched values", AT_ONCE, () => {
    assert.equal(answerOf('=SUMIFS(Sheet2!A1:XFC1048576,Sheet2!B1:XFD1048576,"")'), 11);
    assert.equal(answerOf('=AVERAGEIFS(Sheet2!A1:XFC1048576,Sheet2!B1:XFD1048576,"")'), 5.5);
    assert.equal(answerOf('=MAXIFS(Sheet2!A1:XFC1048576,Sheet2!B1:XFD1048576,"")'), 6);
  });
  it("answers #VALUE! for ranges of different sizes", AT_ONCE, () =>
    assert.equal(answerOf('=COUNTIFS(Sheet2!A1:XFD1048576,"",Sheet2!A1:XFC1048576,"")'), "#VALUE!"),
  );
  it("still finds a loop through the formula's own cell", AT_ONCE, () => assert.equal(answerOf('=COUNTIF(A1:XFD1048576,"")'), "#REF!"));
});

describe("a table answer too large for the sheet", () => {
  it("is #SPILL! past the sheet's edge", AT_ONCE, () => {
    assert.equal(answerOf("=1+B2:XFD1048576"), "#SPILL!");
    assert.equal(answerOf("=Sheet2!A1:XFD1048576"), "#SPILL!");
    assert.equal(answerOf("=ABS(Sheet2!A1:XFD1)"), "#SPILL!");
  });
  it("is #SPILL! over a filled cell, and says so", AT_ONCE, () => {
    const [first] = new SpreadsheetEngine().calculateWorkbook([
      sheet("Sheet1", [
        [1, "=ABS(C2:D1048576)"],
        [2, 3],
      ]),
    ]);
    assert.equal(first?.data[0]?.[1], "#SPILL!");
    assert.deepEqual(
      first?.errors.map(({ error }) => error),
      ["Spill range is not blank"],
    );
  });
  it("still finds a loop through the formula's own cell", AT_ONCE, () => assert.equal(answerOf("=1+A1:D1048576"), "#REF!"));
  it("is known to reach no further than its cell, so the cells are calculated in the order they were", AT_ONCE, () => {
    // The next pass reads each table's reach to decide which tables a read calculates early.
    const [first] = new SpreadsheetEngine().calculateWorkbook([
      sheet("Sheet1", [
        ["=E3:B5", null, null, "=Sheet1!A3:XFD3"],
        [null, null, null, '=COUNTIF(C2:E7,">=1")'],
      ]),
    ]);
    assert.deepEqual(
      first?.errors.map(({ cell, error }) => [cell.row, cell.col, error]),
      [
        [0, 0, "Spill range is not blank"],
        [0, 3, "Spill range goes past the edge of the sheet"],
        [1, 3, "Circular reference: the cell is part of a loop"],
      ],
    );
  });
});
