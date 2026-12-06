// Text that is no logical value — not empty or TRUE / FALSE, a number's text included — is #VALUE!
// where IF or NOT read it, as Excel answers; it used to read as true, or as its number. AND / OR / XOR
// skip the text of a reference, a single cell's as a range's, and empty text written directly.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { allTrue, anyTrue, directListValues, logicalOf, negated, oddlyTrue } from "../../src/engine/logicalValues.ts";
import { DIV_ZERO_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";

describe("logicalOf", () => {
  it("reads a logical value, a number, a blank and logical text", () => {
    assert.equal(logicalOf(true), true);
    assert.equal(logicalOf(0), false);
    assert.equal(logicalOf(-2), true);
    assert.equal(logicalOf(""), false);
    assert.equal(logicalOf("True"), true);
    assert.equal(logicalOf("FALSE"), false);
    assert.equal(logicalOf("false"), false);
  });

  it("is #VALUE! for other text and the error for an error", () => {
    assert.equal(logicalOf("hello"), VALUE_ERROR);
    assert.equal(logicalOf("yes"), VALUE_ERROR);
    assert.equal(logicalOf("#N/A"), VALUE_ERROR);
    assert.equal(logicalOf(DIV_ZERO_ERROR), DIV_ZERO_ERROR);
  });

  it("is #VALUE! for a number's text, padded words and blank text, as Excel answers IF and NOT", () => {
    ["0", "1", "-1", "0.5", "1e3", " 5 ", "  ", " True ", "TRUE!!", "TRUEX", "真"].forEach((text) => assert.equal(logicalOf(text), VALUE_ERROR, text));
  });
});

describe("directListValues", () => {
  it("reads TRUE / FALSE text, spaces around allowed, as that logical value", () => {
    assert.deepEqual(directListValues("TRUE"), [true]);
    assert.deepEqual(directListValues("  false "), [false]);
    assert.deepEqual(directListValues("True"), [true]);
  });

  it("skips empty text and text of spaces only", () => {
    assert.deepEqual(directListValues(""), []);
    assert.deepEqual(directListValues("   "), []);
    assert.deepEqual(directListValues("\t"), []);
  });

  it("keeps any other text, to be refused, and passes other values through", () => {
    assert.deepEqual(directListValues("0"), ["0"]);
    assert.deepEqual(directListValues("1"), ["1"]);
    assert.deepEqual(directListValues("hello"), ["hello"]);
    assert.deepEqual(directListValues("TRUE FALSE"), ["TRUE FALSE"]);
    assert.deepEqual(directListValues(0), [0]);
    assert.deepEqual(directListValues(true), [true]);
    assert.deepEqual(directListValues(DIV_ZERO_ERROR), [DIV_ZERO_ERROR]);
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
    assert.equal(formulaValue('=AND("  TRUE  ",TRUE)'), true);
  });

  it("is #VALUE! when it is a number's text", () => {
    ['=AND("1")', '=OR("0")', '=XOR("1")', '=AND("0","1")', '=NOT("0")', '=NOT("1")', '=IF("0",1,2)', '=IF("  TRUE  ",1,2)'].forEach((formula) =>
      assert.equal(formulaValue(formula), "#VALUE!", formula),
    );
  });

  it("is skipped by AND / OR / XOR when empty, #VALUE! when nothing else is left", () => {
    assert.equal(formulaValue('=AND("",TRUE)'), true);
    assert.equal(formulaValue('=OR("",FALSE)'), false);
    assert.equal(formulaValue('=XOR("",TRUE)'), true);
    assert.equal(formulaValue('=OR("")'), "#VALUE!");
    assert.equal(formulaValue('=AND("","")'), "#VALUE!");
    assert.equal(formulaValue('=LET(x,"",AND(x,TRUE))'), true);
    assert.equal(formulaValue('=AND(LET(x,SEQUENCE(2),""),TRUE)'), true);
    assert.equal(formulaValue('=OR(LET(x,SEQUENCE(2)," "))'), "#VALUE!");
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
