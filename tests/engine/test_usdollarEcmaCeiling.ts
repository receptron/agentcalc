// USDOLLAR, en-US DOLLAR's dollar form in every locale, and ECMA.CEILING, Excel's compatibility name
// for CEILING: the answers Excel recorded in formulon's oracle tests (libraz/formulon, Apache-2.0,
// Excel 365 for Mac): tests/oracle/targets/mac-365-en_US/golden/{usdollar,argument_shapes_batch6}.golden.json
// (ja_JP records the same USDOLLAR answers) and
// tests/oracle/targets/mac-365-ja_JP/golden/{ecma_ceiling,error_pair_2}.golden.json.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { dollarText } from "../../src/engine/numberText.ts";
import { expectAll, formulaValue, valueBelow } from "./formulaAnswers.ts";

describe("USDOLLAR: answers Excel recorded", () => {
  it("amounts and decimals", () =>
    expectAll([
      ["=USDOLLAR(1234.5,2)", "$1,234.50"],
      ["=USDOLLAR(1234.5)", "$1,234.50"],
      ["=USDOLLAR(-1234.5,2)", "($1,234.50)"],
      ["=USDOLLAR(-1234.5)", "($1,234.50)"],
      ["=USDOLLAR(1234.567,-2)", "$1,200"],
      ["=USDOLLAR(-1234.5,-1)", "($1,230)"],
      ["=USDOLLAR(2.5,0)", "$3"],
      ["=USDOLLAR(0)", "$0.00"],
      ['=USDOLLAR("12",1)', "$12.0"],
      ["=USDOLLAR(TRUE)", "$1.00"],
      ["=USDOLLAR(1234.5,2.9)", "$1,234.50"],
      ["=USDOLLAR(1E+15,2)", "$1,000,000,000,000,000.00"],
    ]));
  it("the sign of a tiny or rounded-away amount", () =>
    expectAll([
      ["=USDOLLAR(-0.001,2)", "($0.00)"],
      ["=USDOLLAR(-0.4,0)", "($0)"],
      ["=USDOLLAR(-4,-1)", "$0"],
    ]));
  it("errors", () =>
    expectAll([
      ["=USDOLLAR(1,128)", "#VALUE!"],
      ['=USDOLLAR("abc")', "#VALUE!"],
      ["=USDOLLAR(1/0)", "#DIV/0!"],
    ]));
  it("argument shapes", () => {
    assert.equal(formulaValue("=INDEX(USDOLLAR({1234.5,1234.5},2),2)"), "$1,234.50");
    assert.equal(valueBelow([[1234.5, ""]], "=USDOLLAR(A1,B1)"), "$1,235");
    assert.equal(valueBelow([["", 2]], "=USDOLLAR(A1,B1)"), "$0.00");
  });
  it("keeps the dollar form where DOLLAR writes ja-JP's yen", () => {
    assert.equal(formulaValue("=USDOLLAR(-98765.4321,3)"), "($98,765.432)");
    assert.equal(formulaValue("=DOLLAR(-98765.4321,3)"), "¥-98,765.432");
  });
});

describe("ECMA.CEILING: answers Excel recorded", () => {
  it("numbers and significance", () =>
    expectAll([
      ["=ECMA.CEILING(4.3,2)", 6],
      ["=ECMA.CEILING(-4.3,2)", -4],
      ["=ECMA.CEILING(-4.3,-2)", -6],
      ["=ECMA.CEILING(4.3,-2)", "#NUM!"],
      ["=ECMA.CEILING(4.3,0)", 0],
      ["=ECMA.CEILING(0,2)", 0],
      ["=ECMA.CEILING(4.3,2.5)", 5],
      ['=ECMA.CEILING("4.3",2)', 6],
      ["=ECMA.CEILING(TRUE,2)", 2],
      ["=ECMA.CEILING(2,TRUE)", 2],
    ]));
  it("the first error left to right", () =>
    expectAll([
      ['=ECMA.CEILING("x",1/0)', "#VALUE!"],
      ['=ECMA.CEILING(1/0,"x")', "#DIV/0!"],
      ["=ECMA.CEILING(1/0,SQRT(-1))", "#DIV/0!"],
    ]));
  it("a range is read cell by cell", () => assert.equal(valueBelow([[4.3], [-4.3], [0.7]], "=INDEX(ECMA.CEILING(A1:A3,2),2)"), -4));
});

describe("dollarText's parentheses", () => {
  it("follow the number's sign with zero or more decimals", () => {
    assert.equal(dollarText(-0.4, 0), "($0)");
    assert.equal(dollarText(-0.001, 2), "($0.00)");
    assert.equal(dollarText(0.4, 0), "$0");
  });
  it("follow the rounded number's sign with negative decimals", () => {
    assert.equal(dollarText(-4, -1), "$0");
    assert.equal(dollarText(-5, -1), "($10)");
    assert.equal(dollarText(-49, -2), "$0");
    assert.equal(dollarText(-4, -1.5), "$0");
  });
});
