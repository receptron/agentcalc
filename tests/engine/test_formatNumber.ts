// FORMATNUMBER, from Excel (https://support.microsoft.com/en-us/excel/functions/formatnumber-function):
// the number unchanged, shown in the format attached to it where its cell has none of its own.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { isWholeFormatNumberCall } from "../../src/engine/formatNumberCall.ts";
import { newPreferredFormatRecord } from "../../src/engine/preferredFormats.ts";
import { displayFormatOf, formatCellForDisplay } from "../../src/engine/cellFormatting.ts";
import type { CellValue, SpreadsheetCell } from "../../src/engine/types.ts";

const shown = (rows: SpreadsheetCell[][]): CellValue[][] => new SpreadsheetEngine().calculate({ name: "S", data: rows }).data;
const shownAlone = (formula: string, format?: string): CellValue =>
  shown([[format === undefined ? { v: formula } : { v: formula, f: format }]])[0]?.[0] ?? null;

describe("isWholeFormatNumberCall", () => {
  it("is one FORMATNUMBER call, with or without its = and brackets", () => {
    ['=FORMATNUMBER(A1,"0.00")', "FORMATNUMBER(A1)", "=formatnumber (A1, B1)", '=(FORMATNUMBER(A1,"0)"))', "= FORMATNUMBER(SUM(A1:A3),B1)"].forEach((formula) =>
      assert.equal(isWholeFormatNumberCall(formula), true, formula),
    );
  });
  it("is not a call something else is done to, or another function", () => {
    [
      '=FORMATNUMBER(A1,"0.00")+1',
      '=FORMATNUMBER(SUM(T[x(]),"0.00")+SUM(1)',
      '=FORMATNUMBER(LEN("\\"),"0.00")+SUM(1)',
      '=-FORMATNUMBER(A1,"0")',
      "=FORMATNUMBER(A1)*FORMATNUMBER(B1)",
      '=TEXT(A1,"0")',
      "=SUM(FORMATNUMBER(A1))",
      "",
      "=",
      "FORMATNUMBER",
      "=FORMATNUMBER(A1",
    ].forEach((formula) => assert.equal(isWholeFormatNumberCall(formula), false, formula));
  });
});

describe("newPreferredFormatRecord", () => {
  it("keeps the last format attached to each cell", () => {
    const record = newPreferredFormatRecord();
    record.attach({ row: 0, col: 0 }, "0.0");
    record.attach({ row: 0, col: 0 }, "0.00");
    record.attach({ row: 1, col: 2 }, "");
    record.attach({ row: 2, col: 0 }, "0.00");
    record.attach({ row: 2, col: 0 }, null);
    assert.equal(record.at(0, 0), "0.00");
    assert.equal(record.at(1, 2), "");
    assert.equal(record.at(2, 0), null);
  });
  it("is null for a cell with none, and attaches nothing outside a cell", () => {
    const record = newPreferredFormatRecord();
    record.attach(undefined, "0.00");
    assert.equal(record.at(0, 0), null);
    assert.equal(record.at(-1, Number.NaN), null);
  });
});

describe("displayFormatOf with a preferred format", () => {
  const formula = '=FORMATNUMBER(A1,"0.00")';
  it("shows where the cell has no format of its own, or General", () => {
    assert.equal(displayFormatOf({ format: "", formula }, 1, false, false, "0.00"), "0.00");
    assert.equal(displayFormatOf({ format: "General", formula }, 1, false, false, "0.00"), "0.00");
    assert.equal(displayFormatOf({ format: "", formula }, 1, false, false, ""), "");
  });
  it("gives way to the cell's own format", () => {
    assert.equal(displayFormatOf({ format: "0%", formula }, 1, false, false, "0.00"), "0%");
  });
  it("is the format as before when there is none", () => {
    assert.equal(displayFormatOf({ format: "", formula }, 1, false, false, null), null);
    assert.equal(displayFormatOf({ format: "", formula: "=TO_DOLLARS(1)" }, 1, false, false), "$#,##0.00");
  });
});

describe("formatCellForDisplay with a preferred format", () => {
  it("shows a number in it, and nothing for an empty one", () => {
    assert.equal(formatCellForDisplay({ v: "=X" }, 12.5, false, false, '0.00" hours"'), "12.50 hours");
    assert.equal(formatCellForDisplay({ v: "=X" }, 12.5, false, false, ""), "");
  });
  it("leaves text, errors and Booleans as they are", () => {
    assert.equal(formatCellForDisplay({ v: "=X" }, "x", false, false, "0.00"), "x");
    assert.equal(formatCellForDisplay({ v: "=X" }, true, false, false, "0.00"), true);
  });
});

describe("FORMATNUMBER", () => {
  it("answers Microsoft's examples", () => {
    const rows = shown([
      [{ v: 12.5 }, { v: '0.00" hours"' }],
      [{ v: "=FORMATNUMBER(A1,B1)" }, { v: "=A2+1" }, { v: "=ISNUMBER(A2)" }, { v: "=FORMATNUMBER(A2)" }],
    ]);
    assert.deepEqual(rows[1], ["12.50 hours", 13.5, true, 12.5]);
    assert.equal(shownAlone('=FORMATNUMBER(1234.5,"$#,##0.00")'), "$1,234.50");
    assert.equal(shownAlone('=FORMATNUMBER(DATE(2026,3,14),"d mmm yyyy")'), "14 Mar 2026");
  });

  it("spills a range one answer per cell, text unchanged", () => {
    const rows = shown([[{ v: 12.5 }, { v: '=FORMATNUMBER(A1:A3,"0.00"" hours""")' }], [{ v: "n/a" }], [{ v: 8 }]]);
    assert.deepEqual(
      rows.map((row) => row[1]),
      ["12.50 hours", "n/a", "8.00 hours"],
    );
  });

  it("reads a table column whose name holds a bracket", () => {
    const withTable = (header: string, formula: string): CellValue[] =>
      new SpreadsheetEngine()
        .calculate({ name: "S", data: [[{ v: header }, { v: formula }], [{ v: 2 }], [{ v: 5 }]], tables: [{ name: "T", range: "A1:A3" }] })
        .data.map((row) => row[1] ?? null);
    assert.deepEqual(withTable("x(", '=FORMATNUMBER(SUM(T[x(]),"0.00")+SUM(1)'), [8, null, null]);
    assert.deepEqual(withTable("x)", '=FORMATNUMBER(T[x)],"0.00")'), ["2.00", "5.00", null]);
  });

  it("shows each cell's own format when one reads another not yet calculated", () => {
    const rows = shown([[{ v: '=FORMATNUMBER(B1,"0.000")' }, { v: '=FORMATNUMBER(2,"0%")' }]]);
    assert.deepEqual(rows[0], ["2.000", "200%"]);
  });

  it("answers the number itself to other formulas", () => {
    const rows = shown([[{ v: '=FORMATNUMBER(2,"0.00")' }, { v: "=A1*3" }, { v: '=TEXT(A1,"0")' }, { v: "=SUM(A1,A1)" }]]);
    assert.deepEqual(rows[0], ["2.00", 6, "2", 4]);
  });

  it("shows nothing for an empty format and the plain number for none", () => {
    assert.equal(shownAlone('=FORMATNUMBER(7,"")'), "");
    assert.equal(shownAlone("=FORMATNUMBER(7)"), 7);
    assert.equal(shownAlone("=FORMATNUMBER(7,)"), 7);
  });

  it("drops the format under arithmetic and inside other calls", () => {
    assert.equal(shownAlone('=FORMATNUMBER(1,"0.00")+1'), 2);
    assert.equal(shownAlone('=-FORMATNUMBER(1,"0.00")'), -1);
    assert.equal(shownAlone('=ABS(FORMATNUMBER(1,"0.00"))'), 1);
    assert.equal(shownAlone('=FORMATNUMBER(LEN("\\"),"0.00")+SUM(1)'), 2);
  });

  it("shows the outermost call's format, and none when it leaves the format out", () => {
    assert.equal(shownAlone('=FORMATNUMBER(FORMATNUMBER(2,"0.0"),"0.000")'), "2.000");
    assert.equal(shownAlone('=FORMATNUMBER(FORMATNUMBER(2,"0.0"))'), 2);
    assert.equal(shownAlone('=FORMATNUMBER(FORMATNUMBER(2,"")+1)'), 3);
  });
});

describe("FORMATNUMBER's format against the cell's, and its refusals", () => {
  it("gives way to the cell's own format, but not to General", () => {
    assert.equal(shownAlone('=FORMATNUMBER(5,"0.00")', "0%"), "500%");
    assert.equal(shownAlone('=FORMATNUMBER(5,"0.00")', "General"), "5.00");
  });

  it("answers text, Booleans and errors unchanged", () => {
    assert.equal(shownAlone('=FORMATNUMBER("x","0.00")'), "x");
    assert.equal(shownAlone('=FORMATNUMBER(TRUE,"0.00")'), true);
    assert.equal(shownAlone('=FORMATNUMBER(1/0,"0.00")'), "#DIV/0!");
  });

  it("is #VALUE! for a format code TEXT cannot read, and passes on an error format", () => {
    assert.equal(shownAlone('=FORMATNUMBER(1,"Standard")'), "#VALUE!");
    assert.equal(shownAlone('=FORMATNUMBER("x","h:nn")'), "#VALUE!");
    assert.equal(shownAlone("=FORMATNUMBER(1,1/0)"), "#DIV/0!");
    assert.equal(shownAlone('=FORMATNUMBER(1,"mm###")'), "#VALUE!");
    assert.equal(shownAlone('=FORMATNUMBER(-1,"0;mm###")'), "#VALUE!");
    assert.equal(shownAlone('=FORMATNUMBER(1,"0;mm###")'), "1");
  });

  it("needs a value and takes at most two arguments", () => {
    assert.match(String(shownAlone("=FORMATNUMBER()")), /^#/);
    assert.match(String(shownAlone('=FORMATNUMBER(1,"0","0")')), /^#/);
  });
});
