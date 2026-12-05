// PERCENTOF: the answers Excel recorded in formulon's oracle tests (libraz/formulon, Apache-2.0,
// tests/oracle/targets/mac-365-en_US/golden/{percentof,argument_shapes_batch9}.golden.json, Excel 365
// for Mac), and the rule against SUM: PERCENTOF(a, b) is SUM(a)/SUM(b).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { percentOf } from "../../src/engine/functions/percent-of-math.ts";
import { expectAll, formulaValue, valueBelow } from "./formulaAnswers.ts";

describe("answers Excel recorded", () => {
  it("each recorded formula", () =>
    expectAll([
      ["=PERCENTOF(2, 10)", 0.2],
      ["=PERCENTOF({2,3}, {2,3,5,10})", 0.25],
      ["=PERCENTOF(50, 0)", "#DIV/0!"],
      ['=PERCENTOF({1,2}, {"a","b"})', "#DIV/0!"],
      ["=PERCENTOF(2, TRUE)", 2],
      ["=PERCENTOF(#N/A, 10)", "#N/A"],
    ]));
  it("a blank cell adds nothing", () => assert.equal(valueBelow([[1], [""]], "=PERCENTOF(A2,10)"), 0));
});

describe("read as SUM reads", () => {
  it("a range's text and logical values are skipped", () => assert.equal(valueBelow([[2, "x", true, 8]], "=PERCENTOF(A1,A1:D1)"), 0.2));
  it("numeric text written directly counts, other text is #VALUE!", () => {
    assert.equal(formulaValue('=PERCENTOF("2", 10)'), 0.2);
    assert.equal(formulaValue('=PERCENTOF("x", 10)'), "#VALUE!");
  });
  it("the first error left to right is the answer", () => {
    assert.equal(formulaValue("=PERCENTOF(1/0, NA())"), "#DIV/0!");
    assert.equal(formulaValue("=PERCENTOF(1, NA())"), "#N/A");
  });
  it("matches SUM over SUM", () => assert.equal(valueBelow([[3, -1, 4, 1.5]], "=PERCENTOF(A1:B1,A1:D1)=SUM(A1:B1)/SUM(A1:D1)"), true));
  it("two arguments exactly", () => assert.equal(formulaValue("=PERCENTOF(1)"), "#ERROR!"));
});

describe("percentOf", () => {
  it("the subset's share of all", () => {
    assert.equal(percentOf([1, 2], [1, 2, 3, 4]), 0.3);
    assert.equal(percentOf([], [5]), 0);
    assert.equal(percentOf([-1], [2]), -0.5);
  });
  it("#DIV/0! when all adds up to 0", () => {
    assert.equal(percentOf([1], []), percentOf([1], [2, -2]));
    assert.equal(percentOf([1], []).toString(), "#DIV/0!");
  });
});
