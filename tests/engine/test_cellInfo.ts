// CELL and INFO: what this workbook holds about a cell and about itself.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cellFormatCode, negativeInColour, positiveInBrackets } from "../../src/engine/cellFormatCode.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue, SheetData } from "../../src/engine/types.ts";

const DATA: SheetData = {
  name: "S",
  data: [
    [{ v: 5, f: "$#,##0.00_);[Red]($#,##0.00)" }, { v: "txt" }, { v: "" }, { v: "=1/0" }],
    [{ v: 0.5, f: "0%" }, { v: 45000, f: "d-mmm-yy" }, { v: '=""' }],
  ],
};
const OTHER: SheetData = { name: "My Data", data: [[{ v: 1 }]] };

/** What each formula answers, each alone in a sheet before S and My Data. */
function answers(formulas: readonly string[]): CellValue[] {
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "F", data: formulas.map((v) => [{ v }]) }, DATA, OTHER]);
  return formulas.map((_, row) => sheet?.data[row]?.[0] ?? "");
}

const expectAnswers = (cases: readonly (readonly [string, CellValue])[]): void => {
  const found = answers(cases.map(([formula]) => formula));
  cases.forEach(([formula, expected], index) => assert.equal(found[index], expected, formula));
};

describe("Microsoft's table of CELL format codes", () => {
  it("gives each listed format its code", () => {
    const table: [string, string][] = [
      ["General", "G"],
      ["0", "F0"],
      ["#,##0", ",0"],
      ["0.00", "F2"],
      ["#,##0.00", ",2"],
      ["$#,##0_);($#,##0)", "C0"],
      ["$#,##0_);[Red]($#,##0)", "C0-"],
      ["$#,##0.00_);($#,##0.00)", "C2"],
      ["$#,##0.00_);[Red]($#,##0.00)", "C2-"],
      ["0%", "P0"],
      ["0.00%", "P2"],
      ["0.00E+00", "S2"],
      ["# ?/?", "G"],
      ["# ??/??", "G"],
      ["m/d/yy", "D4"],
      ["m/d/yy h:mm", "D4"],
      ["mm/dd/yy", "D4"],
      ["d-mmm-yy", "D1"],
      ["dd-mmm-yy", "D1"],
      ["d-mmm", "D2"],
      ["dd-mmm", "D2"],
      ["mmm-yy", "D3"],
      ["mm/dd", "D5"],
      ["h:mm AM/PM", "D7"],
      ["h:mm:ss AM/PM", "D6"],
      ["h:mm", "D9"],
      ["h:mm:ss", "D8"],
    ];
    table.forEach(([format, code]) => assert.equal(cellFormatCode(format), code, format));
  });

  it("gives a format it does not list the code of the one it is written like", () => {
    assert.equal(cellFormatCode(undefined), "G");
    assert.equal(cellFormatCode("@"), "G");
    assert.equal(cellFormatCode('0.0 "kg"'), "F1");
    assert.equal(cellFormatCode("yyyy-mm-dd"), "D4");
    assert.equal(cellFormatCode("(0.00)"), "F2()");
    assert.equal(cellFormatCode('"(x)"0'), "F0");
  });

  it("reads a colour only in the negative section, and brackets only in the positive one", () => {
    assert.equal(negativeInColour("0;[Red]-0"), true);
    assert.equal(negativeInColour("[Red]0;-0"), false);
    assert.equal(positiveInBrackets("(0);0"), true);
    assert.equal(positiveInBrackets("0;(0)"), false);
  });
});

describe("CELL", () => {
  it("answers a cell's place, contents and kind", () =>
    expectAnswers([
      ['=CELL("address",S!B1)', "S!$B$1"],
      ["=CELL(\"address\",'My Data'!A1)", "'My Data'!$A$1"],
      ['=CELL("col",S!C2)', 3],
      ['=CELL("row",S!B2:C9)', 2],
      ['=CELL("contents",S!A1)', 5],
      ['=CELL("contents",S!B1)', "txt"],
      ['=CELL("contents",S!C1)', 0],
      ['=CELL("contents",S!C2)', ""],
      ['=CELL("contents",S!D1)', "#DIV/0!"],
      ['=CELL("type",S!A1)', "v"],
      ['=CELL("type",S!B1)', "l"],
      ['=CELL("type",S!C1)', "b"],
      ['=CELL("type",S!C2)', "l"],
      ['=CELL("type",S!D1)', "v"],
      ['=CELL("prefix",S!B1)', "'"],
      ['=CELL("prefix",S!A1)', ""],
      ['=CELL("filename",S!A1)', ""],
      ['=CELL("ADDRESS",S!A1)', "S!$A$1"],
    ]));

  it("answers a cell's number format", () =>
    expectAnswers([
      ['=CELL("format",S!A1)', "C2-"],
      ['=CELL("color",S!A1)', 1],
      ['=CELL("parentheses",S!A1)', 0],
      ['=CELL("format",S!A2)', "P0"],
      ['=CELL("format",S!B2)', "D1"],
      ['=CELL("format",S!B1)', "G"],
    ]));

  it("reads the reference a call names, and the formula's own cell when it is left out", () =>
    expectAnswers([
      ['=CELL("address",INDIRECT("S!B2"))', "S!$B$2"],
      ['=CELL("address",IF(TRUE,S!C1,S!A1))', "S!$C$1"],
      ['=CELL("address",OFFSET(S!A1,1,1))', "S!$B$2"],
      ['=CELL("address")', "$A$4"],
      ['=CELL("row",A1)', 1],
    ]));

  it("answers every cell as locked, as Excel's cells are until unlocked", () =>
    expectAnswers([
      ['=CELL("protect",S!A1)', 1],
      ['=CELL("PROTECT",S!C1)', 1],
      ['=CELL("protect")', 1],
      ['=CELL("protect",5)', "#VALUE!"],
    ]));

  it("is #N/A for what no workbook here keeps, and #VALUE! for no type or no single reference", () =>
    expectAnswers([
      ['=CELL("width",S!A1)', "#N/A"],
      ['=CELL("bogus",S!A1)', "#VALUE!"],
      ['=CELL("type",5)', "#VALUE!"],
      ['=CELL("address",(S!A1,S!B1))', "#VALUE!"],
      ['=CELL("address",Nowhere!A1)', "#REF!"],
      ["=CELL(1/0,S!A1)", "#DIV/0!"],
    ]));
});

describe("INFO", () => {
  it("answers the number of sheets and how they recalculate", () =>
    expectAnswers([
      ['=INFO("numfile")', 3],
      ['=INFO("RECALC")', "Automatic"],
      ['=INFO("system")', "#N/A"],
      ['=INFO("osversion")', "#N/A"],
      ['=INFO("x")', "#VALUE!"],
    ]));
});
