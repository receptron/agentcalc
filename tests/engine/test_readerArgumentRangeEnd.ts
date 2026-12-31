// A catcher with a calculated first argument passes its fallback holding an error only where the range is a whole
// argument of a plain reader (plainDecision.ts `endsInReaderArgument`): there the reader answers one value, so no
// spill appears that a cell read earlier may already have read past (#991).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { endsBesideOneCell, endsInReaderArgument } from "../../src/engine/plainDecision.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

const CALL = "IFERROR(1/0,A3)";
// Draws told apart, so a draw taken on another pass changes the answer.
const LOOP_SCRIPT = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9];

/** Where `CALL` stands in `before` + `CALL` + `after`: both tellings of its range. */
function told(before: string, after: string): { beside: boolean; reader: boolean } {
  const text = `${before}${CALL}${after}`;
  const end = before.length + CALL.length;
  return { beside: endsBesideOneCell(text, before.length, end), reader: endsInReaderArgument(text, before.length, end) };
}

const shown = (cell: CellValue): CellValue => (isSpreadsheetErrorValue(cell) ? cell.code : cell);

/** The first row of a sheet where B1 reads C2 before C1's formula `c1` is calculated, D1 adds them and E1 draws only
 *  where D1 is 2; A1 = `=NA()` and A2 = 2. */
function earlierReader(c1: string): { answer: CellValue[]; draws: number } {
  const rows: StoredCellValue[][] = [
    ["=NA()", "=C2", c1, "=B1+C2", "=IF(D1=2,RAND(),0)"],
    [2, "", "", "", ""],
  ];
  const data = rows.map((row) => row.map((v) => ({ v })));
  return withScriptedDraws([0.5], () => (new SpreadsheetEngine().calculate({ name: "S", data }).data[0] ?? []).map(shown));
}

describe("a range a catcher ends, as a whole argument of a plain reader", () => {
  it("tells a whole argument of a reader held by no other call", () => {
    ["=ROWS(A1:", "=SUM(1,A1:", "=COUNTA(B2:", '=SUM("x",A1:'].forEach((before) =>
      [")", ",1)", ")*2"].forEach((after) => assert.deepEqual(told(before, after), { beside: true, reader: true }, `${before}…${after}`)),
    );
    assert.deepEqual(told("=ROWS(", ":A4)"), { beside: true, reader: true });
  });

  it("refuses the whole formula, which spills the range, though the range ends beside one cell", () => {
    [
      ["=A1:", ""],
      ["A1:", ""],
      ["=", ":A4"],
      ["$A$1:", ""],
    ].forEach(([before = "", after = ""]) => assert.deepEqual(told(before, after), { beside: true, reader: false }, `${before}…${after}`));
  });

  it("refuses what is no range beside one cell, or held by a call that is no plain reader", () => {
    [
      ["=SUM(SUM(A1:", "))"],
      ["=IF(TRUE,A1:", ")"],
      ["=FOO(A1:", ")"],
      ["=(A1:", ")"],
      ["=1+A1:", ""],
      ["=A1 :", ""],
      ["=ROWS(", ":A4:A5)"],
      ["=SUM(", ")"],
      ["", ""],
    ].forEach(([before = "", after = ""]) => assert.deepEqual(told(before, after), { beside: false, reader: false }, `${before}…${after}`));
  });
});

describe("a calculated-first catcher's error-holding fallback among other cells", () => {
  it("leaves a catcher whose answer would spill to main's reading, where a cell read earlier would miss the spill", () => {
    const unpassed = { answer: ["#N/A", 0, "#N/A", 0, 0], draws: 0 };
    assert.deepEqual(earlierReader("=IFERROR(1/0,A1):A2"), unpassed);
    assert.deepEqual(earlierReader("=A2:IFNA(NA(),A1)"), unpassed);
    assert.deepEqual(earlierReader("=IFNA(IFERROR(1/0,A1):A2,5)"), { answer: ["#N/A", 0, 5, 0, 0], draws: 0 });
    assert.deepEqual(earlierReader("=IFERROR(RAND()/0,A1):A2"), { answer: ["#N/A", 0, "#N/A", 0, 0], draws: 1 });
    assert.deepEqual(earlierReader("=ROWS(IFERROR(1/0,A1):A2)"), { answer: ["#N/A", 0, 2, 0, 0], draws: 0 });
  });

  it("leaves a first argument reading a cell to main's reading, where a loop through it would answer provisionally", () => {
    // B1 loops through its first argument, directly or through D1; C1 draws only where B1 answered 2 meanwhile.
    ["B1/0", "D1/0"].forEach((first) => {
      const rows: StoredCellValue[][] = [
        ["=NA()", `=ROWS(IFERROR(${first},A1):A2)`, "=IF(B1=2,RAND(),0)", "=B1"],
        [2, "", "", ""],
      ];
      const data = rows.map((row) => row.map((v) => ({ v })));
      const run = withScriptedDraws([0.5], () => (new SpreadsheetEngine().calculate({ name: "S", data }).data[0] ?? []).map(shown));
      assert.deepEqual(run, { answer: ["#N/A", "#REF!", "#REF!", "#REF!"], draws: 0 }, first);
    });
  });

  it("leaves a fallback on another sheet to main's reading: joined to the range's other end it reads that end there too", () => {
    const sheetT = [["=NA()"], [3]].map((row) => row.map((v) => ({ v })));
    ["=SUM(IFERROR(1/0,T!A1):A2)", "=ROWS(IFNA(NA(),'My Sheet'!$A$1):A2)"].forEach((formula) => {
      const data = [
        [1, formula, "=IF(ISNA(B1),1,RAND())"],
        [2, "", ""],
      ].map((row) => row.map((v) => ({ v })));
      const run = withScriptedDraws([0.5], () => {
        const [sheet] = new SpreadsheetEngine().calculateWorkbook([
          { name: "S", data },
          { name: "T", data: sheetT },
          { name: "My Sheet", data: sheetT },
        ]);
        return (sheet?.data[0] ?? []).map(shown);
      });
      assert.deepEqual(run, { answer: [1, "#N/A", 1], draws: 0 }, formula);
    });
  });

  it("leaves a drawing first to main's reading, where a loop back through the range would draw it again on each pass", () => {
    // A2 reads B1, so the range B1 reads loops back; C1 draws after it.
    const looped = (b1: string): { answer: CellValue[]; draws: number } => {
      const data = [
        ["=NA()", b1, "=RAND()"],
        ["=B1", "", ""],
      ].map((row) => row.map((v) => ({ v })));
      return withScriptedDraws(LOOP_SCRIPT, () => (new SpreadsheetEngine().calculate({ name: "S", data }).data[0] ?? []).map(shown));
    };
    assert.deepEqual(looped("=SUM(IFERROR(RAND()/0,A1):A2)"), { answer: ["#N/A", "#N/A", LOOP_SCRIPT[1]], draws: 2 });
    assert.deepEqual(looped("=SUM(IFERROR(1/0,A1):A2)"), looped("=SUM(A1:A2)"));
  });
});
