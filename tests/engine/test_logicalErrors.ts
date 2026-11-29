// IF / AND / OR / NOT with an error among their values answer that error, as Excel does:
// `coerceToBoolean` reads an error as true, so `IF(A1,…)` over a #DIV/0! cell took the true branch.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { allTrue, anyTrue, firstError, negated } from "../../src/engine/logicalValues.ts";
import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { valueBelow } from "./formulaAnswers.ts";

describe("logicalValues", () => {
  it("answers the first error among the values", () => {
    assert.equal(firstError([1, NA_ERROR, DIV_ZERO_ERROR]), NA_ERROR);
    assert.equal(firstError([1, "#N/A", true]), undefined);
    assert.equal(firstError([]), undefined);
  });

  it("lets an error win over any FALSE or TRUE", () => {
    assert.equal(allTrue([false, NUM_ERROR]), NUM_ERROR);
    assert.equal(anyTrue([true, NUM_ERROR]), NUM_ERROR);
    assert.equal(negated(NA_ERROR), NA_ERROR);
  });

  it("reads the values as before when none is an error", () => {
    assert.equal(allTrue([1, "TRUE", " 5 "]), true);
    assert.equal(allTrue([1, 0]), false);
    assert.equal(anyTrue([0, "", "false"]), false);
    assert.equal(anyTrue([0, "0", 2]), true);
    assert.equal(negated(""), true);
    assert.equal(negated("false"), true);
  });
});

describe("IF / AND / OR / NOT over an error", () => {
  const rows = [["=1/0", 5, "#N/A"]];

  it("answers the condition's error", () => {
    assert.equal(valueBelow(rows, '=IF(A1,"a","b")'), "#DIV/0!");
    assert.equal(valueBelow(rows, '=IF(SQRT(-1),"a","b")'), "#NUM!");
    assert.equal(valueBelow(rows, '=IF(XLOOKUP(9,B1:B1,B1:B1)>2,"a","b")'), "#N/A");
  });

  it("answers the first error among AND / OR arguments, and NOT's", () => {
    assert.equal(valueBelow(rows, "=AND(A1,TRUE)"), "#DIV/0!");
    assert.equal(valueBelow(rows, "=AND(1,0,A1)"), "#DIV/0!");
    assert.equal(valueBelow(rows, "=OR(FALSE,A1)"), "#DIV/0!");
    assert.equal(valueBelow(rows, "=OR(1,A1)"), "#DIV/0!");
    assert.equal(valueBelow(rows, "=NOT(A1)"), "#DIV/0!");
  });

  it("reads text that only spells an error as text", () => {
    assert.equal(valueBelow(rows, '=IF(C1,"a","b")'), "#VALUE!");
    assert.equal(valueBelow(rows, "=AND(C1,TRUE)"), true);
  });

  it("is caught by IFERROR", () => {
    assert.equal(valueBelow(rows, '=IFERROR(IF(A1,"a","b"),"caught")'), "caught");
  });
});

describe("AND / OR over a range", () => {
  it("reads the range's numbers and logical values, skipping text and blanks", () => {
    assert.equal(valueBelow([[1, "x", ""]], "=AND(A1:C1)"), true);
    assert.equal(valueBelow([[1, 0, "x"]], "=AND(A1:C1)"), false);
    assert.equal(valueBelow([[0, "x", ""]], "=OR(A1:C1)"), false);
    assert.equal(valueBelow([[0, "x", ""]], "=AND(1,A1:C1)"), false);
  });

  it("answers an error in the range", () => {
    assert.equal(valueBelow([[1, "=1/0"]], "=AND(A1:B1)"), "#DIV/0!");
    assert.equal(valueBelow([[1, "=1/0"]], "=OR(A1:B1)"), "#DIV/0!");
  });

  it("reads an array constant or a table a call answers the same way", () => {
    assert.equal(valueBelow([[1]], "=AND({TRUE,FALSE})"), false);
    assert.equal(valueBelow([[1]], "=OR({TRUE,FALSE})"), true);
    assert.equal(valueBelow([[1]], '=AND({1,"x",TRUE})'), true);
    assert.equal(valueBelow([[1]], '=AND({"x"})'), "#VALUE!");
    assert.equal(valueBelow([[1]], "=OR({0})"), false);
    assert.equal(valueBelow([[1, 0]], "=OR(A1:B1>0)"), true);
    assert.equal(valueBelow([[1, 0]], "=AND(A1:B1>0)"), false);
    assert.equal(valueBelow([[1, "=1/0"]], "=AND(A1:B1>0)"), "#DIV/0!");
  });

  it("is #REF! for a range on a sheet that does not exist", () => {
    assert.equal(valueBelow([[1]], "=AND(NoSuch!A1:B1,TRUE)"), "#REF!");
    assert.equal(valueBelow([[1]], "=OR(FALSE,NoSuch!A1:B1)"), "#REF!");
  });

  it("is #VALUE! when no range holds a value to read", () => {
    assert.equal(valueBelow([["x", ""]], "=AND(A1:B1)"), "#VALUE!");
    assert.equal(valueBelow([["x", ""]], "=OR(A1:B1,A1:B1)"), "#VALUE!");
  });
});
