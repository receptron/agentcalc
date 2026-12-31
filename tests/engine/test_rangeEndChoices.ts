// A choosing call ending a range is read by the spill-candidate scan as a range over several cells (rangeEndChoices.ts),
// so a cell reading where that range spills reads its table, and a loop through the table is reported.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { withRangeEndChoicesAsRanges } from "../../src/engine/rangeEndChoices.ts";

const shown = (cell: CellValue): CellValue => (isSpreadsheetErrorValue(cell) ? cell.code : cell);

/** The grid calculated from `rows`, errors as their codes. */
function calculated(rows: readonly (readonly StoredCellValue[])[]): CellValue[][] {
  const data = rows.map((row) => row.map((v) => ({ v })));
  return new SpreadsheetEngine().calculate({ name: "S", data }).data.map((row) => row.map(shown));
}

/** The issue's sheet: A1:A3 = 1, 2, `third`, B1 reading C2, and `formula` in C1. */
const beside = (formula: string, third: StoredCellValue = 3): CellValue[][] =>
  calculated([
    [1, "=C2", formula],
    [2, "", ""],
    [third, "", ""],
  ]);

describe("withRangeEndChoicesAsRanges", () => {
  it("writes each choosing call beside `:` as a range over several cells", () => {
    [
      ["IFERROR(1/0,A1):A2", "A1:B2:A2"],
      ["A2:IF(TRUE,A1)", "A2:A1:B2"],
      ["IFS(TRUE,A1):A2", "A1:B2:A2"],
      ["CHOOSE(1,A1):A2", "A1:B2:A2"],
      ["SWITCH(1,1,A1):A2", "A1:B2:A2"],
      ["A2:IFNA(NA(),A1)", "A2:A1:B2"],
      ["iferror(1/0,A1):A2", "A1:B2:A2"],
      ["IF (TRUE,A1):A2", "A1:B2:A2"],
      ["IF(TRUE,A1) :A2", "A1:B2 :A2"],
      ["(IF(TRUE,A1)):A2", "A1:B2:A2"],
      ["(( IF(TRUE,A1) )):A2", "A1:B2:A2"],
      ["IF(TRUE,IFERROR(1/0,A1):A2)", "IF(TRUE,A1:B2:A2)"],
      ["IFNA(IFERROR(1/0,A1):A2,5)", "IFNA(A1:B2:A2,5)"],
      ["IF(TRUE,A1):IF(TRUE,A3)", "A1:B2:A1:B2"],
      ["IF(TRUE,A1:IF(TRUE,A2)):A3", "A1:B2:A3"],
      ['IF(TRUE,")",A1):A2', "A1:B2:A2"],
    ].forEach(([written = "", read = ""]) => assert.equal(withRangeEndChoicesAsRanges(written), read, written));
  });

  it("leaves every other formula as written", () => {
    [
      "IF(TRUE,A1)",
      "IF(TRUE,A1)+A2",
      "SUM(IF(TRUE,A1)):A2",
      "SUM((IF(TRUE,A1))):A2",
      "INDEX(A1:A3,1):A2",
      "LET(x,A1,x):A2",
      "MYIF(TRUE,A1):A2",
      "IF.X(A1):A2",
      '"IF(TRUE,A1):A2"',
      "IF(TRUE,A1",
      "A1:A2",
      "",
    ].forEach((written) => assert.equal(withRangeEndChoicesAsRanges(written), written, written));
  });
});

describe("a cell reading where a choosing call's range spills", () => {
  it("reads the spilled table, as with the range written out", () => {
    ["=IFERROR(1/0,A1):A2", "=IF(TRUE,IFERROR(1/0,A1):A2)", "=IF(TRUE,A1):A2", "=A2:CHOOSE(1,A1)", "=(IFNA(NA(),A1)):A2", "=IFERROR(1/0,A1):A2+0"].forEach(
      (formula) => assert.deepEqual(beside(formula), beside("=A1:A2"), formula),
    );
  });

  it("leaves what is told without calculating as it was: a reader whose box the range may reach reads as before", () => {
    // B4 passes C2:C3 only where no table may spill there (writtenValuesOnly.ts); C1 is calculated before B4 reads it.
    const withReader = (formula: string): CellValue[][] =>
      calculated([
        [1, "", formula],
        [2, "", ""],
        [3, "", ""],
        ["", "=SUM(IFERROR(1/0,C2:C3):C4)", ""],
      ]);
    assert.equal(withReader("=IF(TRUE,A1):A3")[3]?.[1], 5);
    assert.equal(withReader("=CHOOSE(3,A1):A3")[3]?.[1], 0);
    assert.equal(withReader("=IFERROR(1/0,A2):A3")[3]?.[1], 3);
  });

  it("reports a loop through the spilled table, as with the range written out", () => {
    assert.deepEqual(beside("=A2:IFERROR(A3,A1)", "=C2+10"), beside("=A2:A3", "=C2+10"));
    assert.deepEqual(beside("=A2:IF(TRUE,A3)", "=C2+10"), beside("=A2:A3", "=C2+10"));
  });
});
