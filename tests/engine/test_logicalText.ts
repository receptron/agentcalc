// Text that is no logical value — not empty, TRUE / FALSE or a number — is #VALUE! where IF,
// NOT, or AND / OR / XOR read it directly; it used to read as true. AND / OR / XOR skip the
// text of a reference, a single cell's as a range's.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { allTrue, anyTrue, logicalOf, negated, oddlyTrue } from "../../src/engine/logicalValues.ts";
import { DIV_ZERO_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";

describe("logicalOf", () => {
  it("reads a logical value, a number, a blank and logical text", () => {
    assert.equal(logicalOf(true), true);
    assert.equal(logicalOf(0), false);
    assert.equal(logicalOf(-2), true);
    assert.equal(logicalOf(""), false);
    assert.equal(logicalOf("  "), false);
    assert.equal(logicalOf(" True "), true);
    assert.equal(logicalOf("FALSE"), false);
    assert.equal(logicalOf("0"), false);
    assert.equal(logicalOf("1e3"), true);
  });

  it("is #VALUE! for other text and the error for an error", () => {
    assert.equal(logicalOf("hello"), VALUE_ERROR);
    assert.equal(logicalOf("yes"), VALUE_ERROR);
    assert.equal(logicalOf("#N/A"), VALUE_ERROR);
    assert.equal(logicalOf(DIV_ZERO_ERROR), DIV_ZERO_ERROR);
  });

  it("answers the first value that cannot be read, in order", () => {
    assert.equal(allTrue([true, "x", DIV_ZERO_ERROR]), VALUE_ERROR);
    assert.equal(anyTrue([DIV_ZERO_ERROR, "x"]), DIV_ZERO_ERROR);
    assert.equal(oddlyTrue([true, "x"]), VALUE_ERROR);
    assert.equal(negated("x"), VALUE_ERROR);
  });
});

describe("text written into a logical function", () => {
  it("is #VALUE! when it is no logical value", () => {
    assert.equal(formulaValue('=AND("hello")'), "#VALUE!");
    assert.equal(formulaValue('=OR(FALSE,"hello")'), "#VALUE!");
    assert.equal(formulaValue('=XOR("hello")'), "#VALUE!");
    assert.equal(formulaValue('=IF("hello",1,2)'), "#VALUE!");
    assert.equal(formulaValue('=NOT("hello")'), "#VALUE!");
    assert.equal(formulaValue('=IFERROR(IF("hello",1,2),"caught")'), "caught");
  });

  it("is read when it spells a logical value", () => {
    assert.equal(formulaValue('=AND("TRUE")'), true);
    assert.equal(formulaValue('=OR("false")'), false);
    assert.equal(formulaValue('=IF("TRUE",1,2)'), 1);
  });

  it("is #VALUE! in IF and NOT when a cell holds it", () => {
    assert.equal(valueBelow([["hello"]], "=IF(A1,1,2)"), "#VALUE!");
    assert.equal(valueBelow([["hello"]], "=NOT(A1)"), "#VALUE!");
    assert.equal(valueBelow([[""]], "=IF(A1,1,2)"), 2);
  });
});

describe("a name bound to text", () => {
  it("is that text written directly", () => {
    assert.equal(formulaValue('=LET(x,"hello",AND(x,TRUE))'), "#VALUE!");
    assert.equal(formulaValue('=LET(x,"hello",OR(x,FALSE))'), "#VALUE!");
    assert.equal(formulaValue('=LET(x,"hello",XOR(x,TRUE))'), "#VALUE!");
    assert.equal(formulaValue('=MAP({"hello"},LAMBDA(x,AND(x,TRUE)))'), "#VALUE!");
    assert.equal(formulaValue('=LET(x,"TRUE",AND(x))'), true);
  });

  it("is a reference's text, skipped, when the name is bound to the reference", () => {
    assert.equal(valueBelow([["hello"]], "=LET(x,A1,AND(x,TRUE))"), true);
  });

  it("is an array's text, skipped, when the name is bound to an array", () => {
    assert.equal(formulaValue('=LET(x,{"hello",TRUE},AND(x))'), true);
    assert.equal(formulaValue('=AND({"hello"},TRUE)'), true);
  });
});

describe("text in a cell AND / OR / XOR read by reference", () => {
  it("is skipped, as a range's text is", () => {
    assert.equal(valueBelow([["hello"]], "=AND(A1,TRUE)"), true);
    assert.equal(valueBelow([["hello"]], "=OR(A1,FALSE)"), false);
    assert.equal(valueBelow([["TRUE"]], "=XOR(A1,TRUE)"), true);
  });

  it("leaves #VALUE! when nothing else is left to read", () => {
    assert.equal(valueBelow([["hello"]], "=AND(A1)"), "#VALUE!");
    assert.equal(valueBelow([[""]], "=OR(A1)"), "#VALUE!");
  });

  it("reads a cell's number, logical value and error", () => {
    assert.equal(valueBelow([[0]], "=OR(A1)"), false);
    assert.equal(valueBelow([[true]], "=AND(A1)"), true);
    assert.equal(valueBelow([["=1/0"]], "=AND(A1,TRUE)"), "#DIV/0!");
  });
});
