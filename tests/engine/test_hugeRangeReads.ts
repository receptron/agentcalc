// A range written corner to corner over most of the sheet, read by a function that skips blank
// cells, answers at once: only the cells inside the sheet's data (and any table spilled past it) can
// hold something. Before, every one of its cells was listed first, and the calculation ran out of memory.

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
