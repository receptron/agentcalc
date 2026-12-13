// A date written as text inside a formula, against the answers Excel saved in IronCalc's test
// workbooks (github.com/ironcalc/IronCalc, xlsx/tests/calc_tests): MATH_AND_TRIGONOMETRY/SUMSQ.xlsx
// B52:B53, EXP_SIGN.xlsx B33:C34, DATE_AND_TIME/DATEVALUE.xlsx B15:B16, LOGICAL/NOT.xlsx D42 and
// TEXT/MINUS_MINUS.xlsx C13. A1 holds `="2024-01-10"` or `=" 2024-01-10 "` in those rows.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { numberFromText } from "../../src/engine/numericCoercion.ts";
import { expectAll } from "./formulaAnswers.ts";
import { cellAt } from "./cellAccess.ts";

const DATE_TEXT = '="2024-01-10"';
const SPACED_DATE_TEXT = '=" 2024-01-10 "';
const SERIAL_2024_01_10 = 45301;
const SERIAL_2020_01_01 = 43831;

/** What `formula` in B1 answers with `first` in A1, and A1's own answer. */
const beside = (first: string, formula: string): [CellValue, CellValue] => {
  const row = new SpreadsheetEngine().calculate({ name: "S", data: [[{ v: first }, { v: formula }]] }).data;
  return [cellAt(row, 0, 0), cellAt(row, 0, 1)];
};

describe("a date written as text in a formula answers as Excel recorded", () => {
  const recorded: readonly [string, string, CellValue][] = [
    [DATE_TEXT, "=SIGN(A1)", 1],
    [SPACED_DATE_TEXT, "=SIGN(A1)", "#VALUE!"],
    [SPACED_DATE_TEXT, "=EXP(A1)", "#VALUE!"],
    [DATE_TEXT, "=SUMSQ(A1:A1)", 0],
    [SPACED_DATE_TEXT, "=SUMSQ(A1:A1)", 0],
    [DATE_TEXT, "=DATEVALUE(A1)", SERIAL_2024_01_10],
    [SPACED_DATE_TEXT, "=DATEVALUE(A1)", SERIAL_2024_01_10],
  ];
  recorded.forEach(([first, formula, expected]) => {
    it(`${formula} with A1 ${first}`, () => assert.equal(beside(first, formula)[1], expected));
  });

  it("the cell holding it is text, spaces kept", () => {
    assert.equal(beside(DATE_TEXT, "=ISTEXT(A1)")[0], "2024-01-10");
    assert.equal(beside(SPACED_DATE_TEXT, "=ISTEXT(A1)")[0], " 2024-01-10 ");
    assert.equal(beside(DATE_TEXT, "=ISTEXT(A1)")[1], true);
  });

  it("is read as its date where a number is needed, and as text elsewhere", () =>
    expectAll([
      ['=--"2020-01-01"', SERIAL_2020_01_01],
      ['=NOT("1/1/2024")', "#VALUE!"],
      ['="2024-01-10"+1', SERIAL_2024_01_10 + 1],
      ['=" 2024-01-10 "+0', "#VALUE!"],
      ['=ISTEXT("2024-01-10")', true],
      ['=LEN("2024-01-10")', 10],
      ['=TRIM(" 2024-01-10 ")', "2024-01-10"],
      ['="2024-01-10"=45301', false],
      ['=VALUE("2024-01-10")', SERIAL_2024_01_10],
      ['=ISODD("2024-01-10")', true],
      ['=GCD({4,"2024-01-10",12})', 1],
    ]));
});

const dayFirstAnswer = (formula: string): CellValue =>
  cellAt(new SpreadsheetEngine({ preferDDMMYYYY: true }).calculate({ name: "S", data: [[{ v: formula }]] }).data, 0, 0);

describe("a sheet that reads dates day first", () => {
  const SERIAL_2024_05_01 = 45413;
  const SERIAL_2024_03_01 = 45352;

  it("reads date text in that order wherever a number is needed", () => {
    assert.equal(dayFirstAnswer('=ABS("1/5/2024")'), SERIAL_2024_05_01);
    assert.equal(dayFirstAnswer('="1/5/2024"+0'), SERIAL_2024_05_01);
    assert.equal(dayFirstAnswer('=ISEVEN("1/5/2024")'), false);
    assert.equal(dayFirstAnswer(`=GCD("1/3/2024",${SERIAL_2024_03_01})`), SERIAL_2024_03_01);
    assert.equal(dayFirstAnswer('=SUM("1/5/2024",0)'), SERIAL_2024_05_01);
  });
});

describe("a date in quotes looked up among date cells", () => {
  it("is text, so it finds no date, as in Excel; DATEVALUE finds it (shown in the date's format)", () => {
    assert.equal(beside("6/1/2024", '=HLOOKUP("6/1/2024",A1:A1,1,FALSE)')[1], "#N/A");
    assert.equal(beside("6/1/2024", '=HLOOKUP(DATEVALUE("2024/6/1"),A1:A1,1,FALSE)')[1], "06/01/2024");
  });
});

describe("numberFromText", () => {
  it("reads a number, spaces around it allowed, and a date with no space before it", () => {
    assert.equal(numberFromText("12", false), 12);
    assert.equal(numberFromText(" 10 ", false), 10);
    assert.equal(numberFromText("25%", false), 0.25);
    assert.equal(numberFromText("2024-01-10", false), SERIAL_2024_01_10);
    assert.equal(numberFromText("24/1/2", false), numberFromText("2024-01-02", false), "year/month/day, as Mac ja-JP Excel reads it");
    assert.equal(numberFromText("1/2/2024", false), null, "month/day/year is no date month-first, as in Mac ja-JP Excel");
    assert.equal(numberFromText("1/2/2024", true), numberFromText("2024-02-01", false));
    assert.equal(numberFromText("2024-01-10 ", false), SERIAL_2024_01_10);
  });

  it("is null for other text, a date with a space before it, and empty text", () => {
    ["", " ", "abc", " 2024-01-10 ", " 2024-01-10", "2024-13-40", "12abc", "Tokyo, Japan"].forEach((text) =>
      assert.equal(numberFromText(text, false), null, JSON.stringify(text)),
    );
  });
});
