// A range written corner to corner past the sheet's data is read without visiting its places past the
// sheet one by one: they are blank cells, filled in one step. Lookups over a full-height column, many
// of them in one workbook, CONCAT and TEXTJOIN over most of the sheet, and `SUM(B2:XFD1048576)` answer
// at once. Before, each lookup read the million cells of its column one by one, and CONCAT over the
// sheet listed billions of cells and ran out of memory.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { AT_ONCE, sheet, type Rows } from "./rawCellSheets.ts";

const LAST_ROW = 1_048_576;
const LOOKUPS = 60;

/** The answer of `formula` in A1, beside B1:C2 = 1, "x"; 3, "". */
function answerOf(formula: string): CellValue | undefined {
  const rows: Rows = [
    [formula, 1, "x"],
    [null, 3, ""],
  ];
  return new SpreadsheetEngine().calculateWorkbook([sheet("Sheet1", rows)])[0]?.data[0]?.[0];
}

const column = (letter: string): string => `$${letter}$1:$${letter}$${LAST_ROW}`;

describe("a range written past the sheet's data", () => {
  it("SUM(B2:XFD1048576)", AT_ONCE, () => assert.equal(answerOf("=SUM(B2:XFD1048576)"), 3));

  it("MATCH, XMATCH and LOOKUP over a full-height column", AT_ONCE, () => {
    assert.equal(answerOf(`=MATCH(3,${column("B")},0)`), 2);
    assert.equal(answerOf(`=XMATCH(3,${column("B")})`), 2);
    assert.equal(answerOf(`=MATCH(99,${column("B")},0)`), "#N/A");
    assert.equal(answerOf(`=LOOKUP(2,${column("B")})`), 1);
  });

  it("XLOOKUP and VLOOKUP over full-height columns", AT_ONCE, () => {
    assert.equal(answerOf(`=XLOOKUP(1,${column("B")},${column("C")})`), "x");
    assert.equal(answerOf(`=VLOOKUP(1,B1:C${LAST_ROW},2,FALSE)`), "x");
  });

  it("CONCAT and TEXTJOIN over most of the sheet", AT_ONCE, () => {
    assert.equal(answerOf("=CONCAT(B1:XFD1048576)"), "1x3");
    assert.equal(answerOf('=TEXTJOIN(",",TRUE,B1:XFD1048576)'), "1,x,3");
    assert.equal(answerOf('=TEXTJOIN(",",FALSE,B1:XFD1048576)'), "#CALC!");
    assert.equal(answerOf('=TEXTJOIN("",FALSE,B1:XFD1048576)'), "1x3");
  });

  it(`${LOOKUPS} lookups over one full-height column in one workbook`, AT_ONCE, () => {
    const rows: Rows = Array.from({ length: LOOKUPS }, (_, row) => [`=MATCH(B${row + 1},${column("B")},0)`, row + 1]);
    const answers = new SpreadsheetEngine().calculateWorkbook([sheet("Sheet1", rows)])[0]?.data.map((cells) => cells[0]);
    assert.deepEqual(
      answers,
      rows.map((_, row) => row + 1),
    );
  });
});
