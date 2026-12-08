// Which expressions answer row by row over their tall ranges, told from the text alone, and the text cut
// to end at a given row.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { rowLocalTallRanges } from "../../src/engine/rowLocalExpression.ts";

const cut = (text: string, row: number): string | undefined => rowLocalTallRanges(text)?.cutAt(row);

describe("rowLocalTallRanges", () => {
  it("finds the tall ranges and the rows they span", () => {
    const tall = rowLocalTallRanges('--(A1:A1048576="x")*Sheet2!B1:C1048576');
    assert.deepEqual(tall && { firstRow: tall.firstRow, lastRow: tall.lastRow, ranges: tall.ranges }, {
      firstRow: 1,
      lastRow: 1048576,
      ranges: ["A1:A1048576", "Sheet2!B1:C1048576"],
    });
  });
  it("cuts every tall range at the row given, leaving single cells and one-row ranges", () => {
    assert.equal(cut("(A2:A900>C1)*B2:B900+$D$1+E1:F1", 9), "(A2:A9>C1)*B2:B9+$D$1+E1:F1");
    assert.equal(cut("A$900:A$2*2", 5), "A$5:A$2*2");
    assert.equal(cut("'My sheet'!A1:A50&\"x\"", 3), "'My sheet'!A1:A3&\"x\"");
  });
  it("accepts calls to functions of one value per argument, logicals, errors and percents", () => {
    ["IF(ISNUMBER(A1:A9),ABS(A1:A9),0)", "LOG10(A1:A9)+TRUE", "IFERROR(A1:A9/B1:B9,#N/A)", "A1:A9*5%", "MID(A1:A9,2,1)", "-A1:A9^2"].forEach((text) =>
      assert.notEqual(rowLocalTallRanges(text), null, text),
    );
  });
  it("refuses tall ranges of different rows, and an expression with no tall range", () => {
    ["A1:A9*B1:B10", "A1:A9*B2:B9", "A1*2", "C1:D1+1", "1"].forEach((text) => assert.equal(rowLocalTallRanges(text), null, text));
  });
  it("refuses whatever could read across rows or intersect", () => {
    ["ROW(A1:A9)", "SUM(A1:A9)*A1:A9", "A1:A9*{1,2}", "A1:A9 B1:B9", "(A1:A9,B1:B9)", "Name*A1:A9", "A:A*1", "A1:A9*Sheet2!Name"].forEach((text) =>
      assert.equal(rowLocalTallRanges(text), null, text),
    );
  });
  it("refuses unbalanced brackets, a comma outside a call, and malformed text", () => {
    ["(A1:A9", "A1:A9)", "(A1:A9,1)", "A1:A9,1", "", "A1:"].forEach((text) => assert.equal(rowLocalTallRanges(text), null, text));
  });
});
