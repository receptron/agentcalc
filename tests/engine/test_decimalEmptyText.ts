// DEC2BIN, DEC2OCT and DEC2HEX read empty text as their number as #VALUE!, as Excel records `DEC2BIN("")`; a blank
// cell is still 0, and the other engineering functions still read empty text as 0 (#1024). Rerun with
// DECIMAL_EMPTY_TEXT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { engineeringNumber } from "../../src/engine/functions/engineeringNumber.ts";
import { NA_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";
import type { CellValue, FormulaValue } from "../../src/engine/types.ts";

describe("engineeringNumber", () => {
  it("reads empty text as 0 or as #VALUE!, as asked", () => {
    assert.equal(engineeringNumber("", "zero", false), 0);
    assert.equal(engineeringNumber("", "refused", false), VALUE_ERROR);
  });

  it("reads every other value the same either way", () => {
    const cases: [FormulaValue, CellValue][] = [
      [5, 5],
      [-2.5, -2.5],
      ["12", 12],
      [" 7 ", 7],
      ["1e1", 10],
      ["x", VALUE_ERROR],
      [" ", VALUE_ERROR],
      [true, VALUE_ERROR],
      [false, VALUE_ERROR],
      [[[1]], VALUE_ERROR],
      [NA_ERROR, NA_ERROR],
    ];
    cases.forEach(([value, expected]) => {
      assert.equal(engineeringNumber(value, "zero", false), expected, String(value));
      assert.equal(engineeringNumber(value, "refused", false), expected, String(value));
    });
  });
});

describe("empty text in the engineering functions, as recorded on Mac en-US, Mac ja-JP and Win ja-JP", () => {
  it("is #VALUE! as DEC2BIN's number", () => {
    assert.equal(formulaValue('=DEC2BIN("")'), "#VALUE!");
  });

  it("is 0 as the digits of BIN2DEC, OCT2DEC and HEX2BIN", () => {
    assert.equal(formulaValue('=BIN2DEC("")'), 0);
    assert.equal(formulaValue('=OCT2DEC("")'), 0);
    assert.equal(formulaValue('=HEX2BIN("")'), "0");
  });

  it("leaves a blank cell 0 as DEC2BIN's number", () => {
    assert.equal(valueBelow([["", "x"]], "=DEC2BIN(A1,4)"), "0000");
  });
});

describe("empty text as DEC2OCT's and DEC2HEX's number, and from a cell", () => {
  it("is #VALUE! however the empty text is written", () => {
    ['=DEC2OCT("")', '=DEC2HEX("",4)', '=DEC2BIN(""&"")', '=DEC2HEX(IF(TRUE,""))'].forEach((formula) =>
      assert.equal(formulaValue(formula), "#VALUE!", formula),
    );
    assert.equal(valueBelow([['=""']], "=DEC2BIN(A1)"), "#VALUE!");
  });

  it("gives way to a failing places, as any unreadable number does", () => {
    assert.equal(formulaValue('=DEC2BIN("",-1)'), "#NUM!");
  });
});

describe("empty text elsewhere in the engineering functions, unrecorded and unchanged", () => {
  it("is still 0 as places, DELTA's, GESTEP's and BESSELJ's number", () => {
    assert.equal(formulaValue('=DEC2BIN(1,"")'), "#NUM!");
    assert.equal(formulaValue('=DELTA("")'), 1);
    assert.equal(formulaValue('=GESTEP("",1)'), 0);
    assert.equal(formulaValue('=BESSELJ("",0)'), 1);
  });
});

const baseSeed = Number(process.env["DECIMAL_EMPTY_TEXT_SEED"] ?? Date.now() % 1_000_000);
const DECIMAL_FUNCTIONS = ["DEC2BIN", "DEC2OCT", "DEC2HEX"];
const DIGIT_FUNCTIONS = ["BIN2DEC", "OCT2DEC", "HEX2DEC", "BIN2HEX", "OCT2BIN", "HEX2OCT"];
const EMPTY_TEXTS = ['""', '""&""', 'IF(TRUE,"")', "A1"];
/** What `formula` answers below A1 holding empty text and a blank B1. */
const answer = (formula: string) => valueBelow([['=""', ""]], formula);
const PLACES = ["", ",1", ",4", ",10", ",0", ",-1", ',"x"', ",1/0", ',""'];

describe(`empty text over generated engineering formulas (seed ${baseSeed})`, () => {
  it("answers as unreadable text in DEC2X, as 0 in the digit functions, and a blank cell as 0", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 200 }).forEach(() => {
      const empty = pick(random, EMPTY_TEXTS);
      const places = pick(random, PLACES);
      const decimal = pick(random, DECIMAL_FUNCTIONS);
      const digits = pick(random, DIGIT_FUNCTIONS);
      const label = `seed ${baseSeed}: ${decimal}/${digits}(${empty}${places})`;
      assert.equal(answer(`=${decimal}(${empty}${places})`), answer(`=${decimal}("x"${places})`), label);
      assert.equal(answer(`=${decimal}(B1${places})`), answer(`=${decimal}(0${places})`), label);
      if (digits.endsWith("DEC")) assert.equal(answer(`=${digits}(${empty})`), answer(`=${digits}("0")`), label);
      else assert.equal(answer(`=${digits}(${empty}${places})`), answer(`=${digits}("0"${places})`), label);
    });
  });
});
