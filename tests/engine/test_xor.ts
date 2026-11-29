// XOR (#225) was #NAME?. It reads its arguments as AND and OR do: a range's or a table's numbers,
// logical values and errors, skipping text and blanks.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { oddlyTrue } from "../../src/engine/logicalValues.ts";
import { DIV_ZERO_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { valueBelow } from "./formulaAnswers.ts";

describe("oddlyTrue", () => {
  it("is TRUE for an odd number of true values", () => {
    assert.equal(oddlyTrue([true]), true);
    assert.equal(oddlyTrue([true, true]), false);
    assert.equal(oddlyTrue([true, 1, "TRUE"]), true);
    assert.equal(oddlyTrue([false, 0, ""]), false);
  });

  it("answers the first error", () => {
    assert.equal(oddlyTrue([true, DIV_ZERO_ERROR]), DIV_ZERO_ERROR);
  });
});

describe("XOR in a sheet", () => {
  it("counts the true values of its arguments, ranges and tables included", () => {
    assert.equal(valueBelow([[1, 0]], "=XOR(A1>0,B1>0)"), true);
    assert.equal(valueBelow([[1, 1]], "=XOR(A1>0,B1>0)"), false);
    assert.equal(valueBelow([[1, "x", "", true]], "=XOR(A1:D1)"), false);
    assert.equal(valueBelow([[1]], "=XOR({TRUE,FALSE,TRUE,TRUE})"), true);
  });

  it("is an error for an error, and #VALUE! when nothing is left to read", () => {
    assert.equal(valueBelow([[1, "=1/0"]], "=XOR(A1:B1)"), "#DIV/0!");
    assert.equal(valueBelow([["x", ""]], "=XOR(A1:B1)"), "#VALUE!");
  });
});
