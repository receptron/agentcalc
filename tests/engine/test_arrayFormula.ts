// ARRAYFORMULA, from Google Sheets (https://support.google.com/docs/answer/3093275): the answer of its
// argument, which this engine already evaluates as a dynamic array. Each case is checked against the
// same formula without the wrapper, so the property is that wrapping changes nothing.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";

type Row = { v: string | number | null }[];

const SHEET: readonly (string | number | null)[][] = [
  [1, "a"],
  [2, null],
  [3, "c"],
];

/** Column C of the calculated sheet, with `formula` written in C1. */
function columnC(formula: string): CellValue[] {
  const data: Row[] = SHEET.map((line, row) => line.map((v) => ({ v })).concat({ v: row === 0 ? formula : null }));
  return new SpreadsheetEngine().calculate({ name: "S", data }).data.map((line) => line[2] ?? null);
}

describe("ARRAYFORMULA answers its argument", () => {
  it("spills the cases on Google's page and their like", () => {
    assert.deepEqual(columnC("=ARRAYFORMULA(A1:A3*2)"), [2, 4, 6]);
    assert.deepEqual(columnC('=ARRAYFORMULA(IF(A1:A3>1,"y","n"))'), ["n", "y", "y"]);
    assert.deepEqual(columnC("=ARRAYFORMULA(SUM(IF(A1:A3>1,A1:A3,0)))"), [5, null, null]);
    assert.deepEqual(columnC("=ARRAYFORMULA(SUMIF(A1:A3,A1:A3))"), [1, 2, 3]);
  });

  it("answers the same as the formula without it", () => {
    ["A1:A3", "A1:A3*2", "LEN(B1:B3)", "INDEX(A1:A3,0,1)", "SUM(A1:A3)", "1", "1/0", "B2", "A1:A3+A1:A2", "ARRAYFORMULA(A1:A3)"].forEach((inner) =>
      assert.deepEqual(columnC(`=ARRAYFORMULA(${inner})`), columnC(`=${inner}`), inner),
    );
  });

  it("is read inside another formula as its argument is", () => {
    assert.deepEqual(columnC("=SUM(ARRAYFORMULA(A1:A3*2))"), [12, null, null]);
    assert.deepEqual(columnC("=ROWS(ARRAYFORMULA(A1:A3))"), [3, null, null]);
  });

  it("answers an error its argument gives, and refuses a call with no argument or two", () => {
    assert.deepEqual(columnC("=ARRAYFORMULA(1/0)"), ["#DIV/0!", null, null]);
    assert.deepEqual(columnC("=ARRAYFORMULA(NOPE(1))"), ["#NAME?", null, null]);
    assert.equal(columnC("=ARRAYFORMULA()")[0], columnC("=SINGLE()")[0]);
    assert.equal(columnC("=ARRAYFORMULA(A1,A2)")[0], columnC("=SINGLE(A1,A2)")[0]);
  });
});
