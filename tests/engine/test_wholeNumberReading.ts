// GCD, LCM and MULTINOMIAL against the answers Excel saved in IronCalc's test workbooks
// (xlsx/tests/calc_tests/MATH_AND_TRIGONOMETRY/GCD_LCM.xlsx and MULTINOMIAL.xlsx in
// github.com/ironcalc/IronCalc): the I and J columns there read a two-cell range, the D and E
// columns the same cells as separate arguments, and K and L an array.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { wholeNumberReading, wholeNumbersOrError } from "../../src/engine/functions/wholeNumberReading.ts";
import { expectAll } from "./formulaAnswers.ts";
import { DIV_ZERO_ERROR, NA_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { cellAt } from "./cellAccess.ts";

type Written = string | number | boolean | null;

/** What `formula` answers in D1, with A1 and B1 holding `first` and `second` (null leaves a cell blank). */
const besideTwo = (first: Written, second: Written, formula: string): CellValue => {
  const cell = (written: Written) => (written === null ? {} : { v: written });
  const data = [[cell(first), cell(second), {}, { v: formula }]];
  return cellAt(new SpreadsheetEngine().calculate({ name: "S", data }).data, 0, 3);
};

// [A1, B1, LCM, GCD] as Excel answered them for the range A1:B1.
const RANGE_ANSWERS: readonly [Written, Written, CellValue, CellValue][] = [
  ['="8"', 2, 8, 2],
  ['=" 10 "', 3, 30, 1],
  ['="0"', '="5"', 0, 5],
  ['="2024-01-10"', 7, 317107, 1],
  [null, 5, 0, 5],
  [null, null, 0, 0],
  ["eight", 2, "#VALUE!", "#VALUE!"],
  ['="@"', 5, "#VALUE!", "#VALUE!"],
  [10, '=""', "#VALUE!", "#VALUE!"],
  ['=""', '=""', "#VALUE!", "#VALUE!"],
  [true, 2, "#VALUE!", "#VALUE!"],
  [false, 2, "#VALUE!", "#VALUE!"],
  [true, false, "#VALUE!", "#VALUE!"],
  ["=1/0", 5, "#DIV/0!", "#DIV/0!"],
  ["=NA()", 5, "#N/A", "#N/A"],
];

// [A1, B1, LCM, GCD] as Excel answered them for A1, B1 and the blank C1 as separate arguments.
const ARGUMENT_ANSWERS: readonly [Written, Written, CellValue, CellValue][] = [
  [null, 5, 5, 5],
  [null, null, "#VALUE!", "#VALUE!"],
  ['="8"', 2, 8, 2],
  [10, '=""', "#VALUE!", "#VALUE!"],
  ["eight", 2, "#VALUE!", "#VALUE!"],
  [true, 2, "#VALUE!", "#VALUE!"],
];

describe("GCD and LCM read a range as Excel does", () => {
  it("numeric text as its number, a blank cell as 0, any other text or a logical value as #VALUE!", () => {
    RANGE_ANSWERS.forEach(([first, second, lcm, gcd]) => {
      const label = JSON.stringify([first, second]);
      assert.equal(besideTwo(first, second, "=LCM(A1:B1)"), lcm, `LCM ${label}`);
      assert.equal(besideTwo(first, second, "=GCD(A1:B1)"), gcd, `GCD ${label}`);
    });
  });

  it("leave out a reference to one blank cell, and answer #VALUE! when nothing is left", () => {
    ARGUMENT_ANSWERS.forEach(([first, second, lcm, gcd]) => {
      const label = JSON.stringify([first, second]);
      assert.equal(besideTwo(first, second, "=LCM(A1,B1,C1)"), lcm, `LCM ${label}`);
      assert.equal(besideTwo(first, second, "=GCD(A1,B1,C1)"), gcd, `GCD ${label}`);
    });
  });
});

describe("GCD, LCM and MULTINOMIAL read an array as Excel does", () => {
  it("numeric text as its number, other text and logical values as #VALUE!", () =>
    expectAll([
      ['=LCM({4,"8",12})', 24],
      ['=GCD({4,"8",12})', 4],
      ['=LCM({4,"2024-01-10",12})', 543612],
      ['=GCD({4,"2024-01-10",12})', 1],
      ['=LCM({4,"eight",12})', "#VALUE!"],
      ['=GCD({4,"eight",12})', "#VALUE!"],
      ["=LCM({4,TRUE,12})", "#VALUE!"],
      ["=GCD({4,TRUE,12})", "#VALUE!"],
      ["=MULTINOMIAL({TRUE,1,2})", "#VALUE!"],
      ["=MULTINOMIAL(TRUE,1,2)", "#VALUE!"],
    ]));

  it("MULTINOMIAL reads a blank inside a range as 0 and a logical value there as #VALUE!", () => {
    assert.equal(besideTwo(1, null, "=MULTINOMIAL(A1:B1,5)"), 6);
    assert.equal(besideTwo(true, 2, "=MULTINOMIAL(A1:B1)"), "#VALUE!");
    assert.equal(besideTwo(true, null, "=MULTINOMIAL(A1,2)"), "#VALUE!");
  });
});

describe("wholeNumberReading", () => {
  it("keeps a number and reads numeric text as its number", () => {
    assert.equal(wholeNumberReading(12, false), 12);
    assert.equal(wholeNumberReading(0, false), 0);
    assert.equal(wholeNumberReading(-3.5, false), -3.5);
    assert.equal(wholeNumberReading("8", false), 8);
    assert.equal(wholeNumberReading(" 10 ", false), 10);
    assert.equal(wholeNumberReading("1,200", false), 1200);
    assert.equal(wholeNumberReading("25%", false), 0.25);
  });

  it("answers an error as itself", () => {
    assert.equal(wholeNumberReading(NA_ERROR, false), NA_ERROR);
    assert.equal(wholeNumberReading(DIV_ZERO_ERROR, false), DIV_ZERO_ERROR);
  });

  it("answers #VALUE! for a logical value, empty text and other text", () => {
    [true, false, "", " ", "eight", "@", "12abc"].forEach((value) => assert.equal(wholeNumberReading(value, false), VALUE_ERROR, JSON.stringify(value)));
  });
});

describe("wholeNumbersOrError", () => {
  it("answers the numbers in order", () => {
    assert.deepEqual(wholeNumbersOrError([4, "8", 12], false), [4, 8, 12]);
  });

  it("answers the first error or #VALUE! in order", () => {
    assert.equal(wholeNumbersOrError([4, NA_ERROR, "x"], false), NA_ERROR);
    assert.equal(wholeNumbersOrError([4, true, NA_ERROR], false), VALUE_ERROR);
  });

  it("answers #VALUE! for nothing at all", () => {
    assert.equal(wholeNumbersOrError([], false), VALUE_ERROR);
  });
});
