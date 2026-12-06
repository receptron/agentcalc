// Operators over text (#643): `="7"%` came back as its own formula text, `=-(B1)` with B1 holding text
// gave the text, and `=+"abc"` gave #VALUE! where Excel's unary `+` returns its operand unchanged.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { withoutUnaryPlus } from "../../src/engine/unaryPlus.ts";
import { percentAsDivision } from "../../src/engine/percentOperator.ts";
import { expectAll, valueBelow } from "./formulaAnswers.ts";

describe("withoutUnaryPlus", () => {
  it("drops a + that opens the formula or follows an operator, bracket or separator", () => {
    assert.equal(withoutUnaryPlus('+"abc"'), '"abc"');
    assert.equal(withoutUnaryPlus("2*+3"), "2*3");
    assert.equal(withoutUnaryPlus("SUM(+1,+2)"), "SUM(1,2)");
    assert.equal(withoutUnaryPlus("1-+-2"), "1--2");
    assert.equal(withoutUnaryPlus("A1>=+1"), "A1>=1");
    assert.equal(withoutUnaryPlus("{+1;+2}"), "{1;2}");
  });

  it("keeps a binary +, an exponent sign and a + inside text or a quoted sheet name", () => {
    assert.equal(withoutUnaryPlus("1+2"), "1+2");
    assert.equal(withoutUnaryPlus("1E+2"), "1E+2");
    assert.equal(withoutUnaryPlus("A1 + B1"), "A1 + B1");
    assert.equal(withoutUnaryPlus('"+"&"a+b"'), '"+"&"a+b"');
    assert.equal(withoutUnaryPlus("'a+b'!A1+1"), "'a+b'!A1+1");
    assert.equal(withoutUnaryPlus("10%+1"), "10%+1");
    assert.equal(withoutUnaryPlus(")+1"), ")+1");
  });

  it("leaves the empty and plus-free formulas as they are", () => {
    assert.equal(withoutUnaryPlus(""), "");
    assert.equal(withoutUnaryPlus("SUM(A1:A3)"), "SUM(A1:A3)");
  });
});

describe("percentAsDivision of a string literal", () => {
  it("divides the whole literal", () => {
    assert.equal(percentAsDivision('"7"%'), '("7"/100)');
    assert.equal(percentAsDivision('1+"7"%'), '1+("7"/100)');
  });
});

describe("operators over text, as Excel answers them", () => {
  it("reads a percent of numeric text as a number and of other text as #VALUE!", () => {
    expectAll([
      ['="7"%', 0.07],
      ['=1+"7"%', 1.07],
      ['="x"%', "#VALUE!"],
      ['="a"&"b"%', "#VALUE!"],
    ]);
  });

  it("negates bracketed text that is a number and gives #VALUE! for other text", () => {
    expectAll([
      ['=-("7")', -7],
      ['=-("abc")', "#VALUE!"],
      ['=-(("abc"))', "#VALUE!"],
      ['=-("1"&"2")', -12],
    ]);
    assert.equal(valueBelow([["abc"]], "=-(A1)"), "#VALUE!");
    assert.equal(valueBelow([["5"]], "=-(A1)*2"), -10);
  });

  it("returns the operand of a unary + unchanged", () => {
    expectAll([
      ['=+""', ""],
      ['=+"abc"', "abc"],
      ['=+"3"', "3"],
      ["=+TRUE", true],
      ['=2*+"3"', 6],
      ['=+("abc")', "abc"],
    ]);
    assert.equal(valueBelow([["abc"]], "=+A1"), "abc");
  });

  it("keeps what did not involve text", () => {
    expectAll([
      ["=10%", 0.1],
      ["=(1+1)%", 0.02],
      ["=-(2)", -2],
      ["=+5", 5],
      ["=1+2", 3],
      ['=("a")&"b"', "ab"],
      ['=("abc")', "abc"],
      ["=1E+2", 100],
    ]);
  });
});
