// A range chain naming a sheet after its first part (`A1:Sheet2!B1`) is on that sheet, as Excel 365 carries the
// sheet to the bare parts. The engine had read `Sheet2` there as column SHEET, millions of cells (#655).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { withRangeChainsOnOneSheet } from "../../src/engine/rangeChainSheets.ts";
import { calculateWorkbook } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";

const SHEETS = ["Sheet1", "Sheet2", "Jan", "Mar", "My S"];
const isSheetName = (name: string): boolean => SHEETS.some((sheet) => sheet.toLowerCase() === name.toLowerCase());

describe("withRangeChainsOnOneSheet", () => {
  it("writes the sheet once at the chain's front", () => {
    const cases: Record<string, string> = {
      "A1:Sheet2!B1": "Sheet2!A1:B1",
      "SUM(A1:Sheet2!B2)+1": "SUM(Sheet2!A1:B2)+1",
      "E5:A4:Sheet2!E1:D2": "Sheet2!E5:A4:E1:D2",
      "Sheet2!C3:D4:Sheet2!E4": "Sheet2!C3:D4:E4",
      "Sheet2!A1:sheet2!B2": "Sheet2!A1:B2",
      "A1:'My S'!B2": "'My S'!A1:B2",
      "A:Sheet2!B": "Sheet2!A:B",
    };
    Object.entries(cases).forEach(([body, written]) => assert.equal(withRangeChainsOnOneSheet(body, isSheetName), written, body));
  });

  it("is a part's error where one is an error, and #REF! for two sheets or ends of two kinds", () => {
    assert.equal(withRangeChainsOnOneSheet("A1:Sheet2!#REF!", isSheetName), "#REF!");
    assert.equal(withRangeChainsOnOneSheet("7-Sheet2!$A1=A2:D6:Sheet2!#REF!=7", isSheetName), "7-Sheet2!$A1=#REF!=7");
    assert.equal(withRangeChainsOnOneSheet("SUM(Sheet1!A1:Sheet2!B1)", isSheetName), "SUM(#REF!)");
    assert.equal(withRangeChainsOnOneSheet("A1:Sheet2!B", isSheetName), "#REF!");
    assert.equal(withRangeChainsOnOneSheet("14:Sheet2!E3", isSheetName), "#REF!");
  });

  it("leaves a chain naming no sheet after its first part, a span of sheets, literals and calls", () => {
    [
      "Sheet2!A1:B2",
      "A1:B2",
      "SUM(Jan:Mar!A1)",
      "COUNT(Jan:Mar!A1:A3)",
      "TRUE:Sheet2!A1",
      "'Jan:Mar'!A1",
      '"A1:Sheet2!B1"',
      "INDEX(A:A,1):B2",
      "Sheet2!A1",
      "Sheet2!A1+Sheet1!B1",
      "",
    ].forEach((body) => assert.equal(withRangeChainsOnOneSheet(body, isSheetName), body, body));
  });
});

describe("a range chain naming its sheet on a later part, in a cell", () => {
  it("is read on that sheet, at once", { timeout: 10_000 }, () => {
    const [sheet] = calculateWorkbook([
      { name: "Sheet1", data: [[1, 2], [{ v: "=SUM(A1:Sheet2!B1)" }], [{ v: "=A1:Sheet2!#REF!" }], [{ v: "=7-Sheet2!$A1=A2:D6:Sheet2!#REF!=7" }]] },
      { name: "Sheet2", data: [[5, 6]] },
    ]);
    const answered: CellValue[] = [1, 2, 3].map((row) => sheet?.data[row]?.[0] ?? null);
    assert.deepEqual(answered, [11, "#REF!", "#REF!"]);
  });
});
