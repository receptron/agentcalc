// A formula's references as Excel writes them when the cell is copied or filled somewhere else
// (https://support.microsoft.com/en-us/office/switch-between-relative-absolute-and-mixed-references-dfec08cd-ae65-4f56-839e-5f0d8d0baca9).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { withReferencesOffset } from "../../src/engine/referenceShift.ts";

type Case = [formula: string, rows: number, cols: number, expected: string];

const check = (cases: Case[]): void =>
  cases.forEach(([formula, rows, cols, expected]) => assert.equal(withReferencesOffset(formula, { rows, cols }), expected, `${formula} by ${rows},${cols}`));

describe("withReferencesOffset", () => {
  it("moves a relative reference by the copy's distance, as fill down of =A1*2 gives =A2*2, =A3*2, …", () => {
    check([
      ["=A1*2", 1, 0, "=A2*2"],
      ["=A1*2", 2, 0, "=A3*2"],
      ["=A1*2", 0, 1, "=B1*2"],
      ["=C5", -2, -1, "=B3"],
      ["=a1+b2", 1, 1, "=B2+C3"],
    ]);
  });

  it("keeps each part written with $, moving only the relative one", () => {
    check([
      ["=$A$1", 5, 5, "=$A$1"],
      ["=$A1", 5, 5, "=$A6"],
      ["=A$1", 5, 5, "=F$1"],
      ["=$A1+A$1+$A$1+A1", 2, 3, "=$A3+D$1+$A$1+D3"],
    ]);
  });

  it("moves both ends of a range, whole columns and whole rows along their own axis only", () => {
    check([
      ["=SUM(A1:B2)", 1, 0, "=SUM(A2:B3)"],
      ["=SUM($A$1:A1)", 3, 0, "=SUM($A$1:A4)"],
      ["=SUM(A:A)", 5, 1, "=SUM(B:B)"],
      ["=SUM($A:B)", 0, 2, "=SUM($A:D)"],
      ["=SUM(1:1)", 1, 0, "=SUM(2:2)"],
      ["=SUM(1:$3)", 2, 7, "=SUM(3:$3)"],
      ["=SUM(A1 : B2)", 1, 0, "=SUM(A2 : B3)"],
    ]);
  });

  it("moves references to other sheets and 3-D references, keeping the prefix as written", () => {
    check([
      ["=Data!A1", 1, 0, "=Data!A2"],
      ["='My data'!B2:C3", 0, -1, "='My data'!A2:B3"],
      ["=Jan:Mar!B2", 1, 0, "=Jan:Mar!B3"],
      ["=SUM(Jan!A1:Mar!A3)", 1, 0, "=SUM(Jan!A2:Mar!A4)"],
    ]);
  });
});

describe("withReferencesOffset", () => {
  it("writes #REF! for a reference a part of which the copy moves off the grid, its prefix kept", () => {
    check([
      ["=A1", -1, 0, "=#REF!"],
      ["=A1+B5", 0, -1, "=#REF!+A5"],
      ["=SUM(A1:A3)", -1, 0, "=SUM(#REF!)"],
      ["=SUM(A2:A1048576)", 1, 0, "=SUM(#REF!)"],
      ["=Data!A1", -1, 0, "=Data!#REF!"],
      ["=XFD1", 0, 1, "=#REF!"],
      ["=A:A", 0, -1, "=#REF!"],
      ["=1:1", -1, 0, "=#REF!"],
    ]);
  });

  it("moves another workbook's relative references too, as Excel does", () => {
    check([
      ["=[1]Data!A1+A1", 1, 0, "=[1]Data!A2+A2"],
      ["=[Book.xlsx]Sheet1!$A1:B2", 1, 1, "=[Book.xlsx]Sheet1!$A2:C3"],
      ["=[1]Data!A1", -1, 0, "=[1]Data!#REF!"],
    ]);
  });

  it("leaves text in quotes, a table's columns, calls and names alone", () => {
    check([
      ['="A1"&A1', 1, 0, '="A1"&A2'],
      ["=Table1[A1]+A1", 1, 1, "=Table1[A1]+B2"],
      ["=Table1[[#This Row],[A1]]*B1", 1, 0, "=Table1[[#This Row],[A1]]*B2"],
      ["=LOG10(A1)", 1, 0, "=LOG10(A2)"],
      ["=TRUE+5", 3, 3, "=TRUE+5"],
    ]);
  });

  it("leaves a reference the copy does not move as written, and a formula with none as it is", () => {
    check([
      ["=a1", 0, 0, "=a1"],
      ["=$a$1+b2", 1, 0, "=$a$1+B3"],
      ["=1+2", 4, 4, "=1+2"],
      ["", 1, 1, ""],
      ["=", 1, 1, "="],
      ['="unclosed A1', 1, 0, '="unclosed A1'],
    ]);
  });
});

// Generated formulas: copying there and back is the formula itself whenever nothing left the grid.
const COLUMNS = ["A", "B", "Z", "AA", "XFD"];
const ROWS = ["1", "2", "9", "100", "1048576"];
const DOLLARS = ["", "$"];

function* generatedFormulas(dollars: readonly string[] = DOLLARS): Generator<string> {
  for (const column of COLUMNS)
    for (const row of ROWS)
      for (const columnDollar of dollars)
        for (const rowDollar of dollars) {
          const cell = `${columnDollar}${column}${rowDollar}${row}`;
          yield `=${cell}`;
          yield `=SUM(${cell}:${cell})*Data!${cell}`;
          yield `=${columnDollar}${column}:${columnDollar}${column}+${rowDollar}${row}:${rowDollar}${row}`;
        }
}

describe("withReferencesOffset over generated formulas", () => {
  const offsets = [-3, -1, 0, 1, 2, 7].flatMap((rows) => [-2, 0, 1, 5].map((cols) => ({ rows, cols })));
  it("comes back to the formula when copied back, or holds #REF! when a part left the grid", () => {
    [...generatedFormulas()].forEach((formula) =>
      offsets.forEach((offset) => {
        const there = withReferencesOffset(formula, offset);
        const back = withReferencesOffset(there, { rows: -offset.rows, cols: -offset.cols });
        assert.ok(back === formula || there.includes("#REF!"), `${formula} by ${JSON.stringify(offset)}: ${there} -> ${back}`);
      }),
    );
  });

  it("leaves a formula whose parts are all absolute as written", () => {
    [...generatedFormulas(["$"])].forEach((formula) => offsets.forEach((offset) => assert.equal(withReferencesOffset(formula, offset), formula, formula)));
  });
});
