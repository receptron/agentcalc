// IF with value_if_false left out (#289): FALSE, as in Excel, where it used to be #ERROR!.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";

describe("IF with two arguments", () => {
  it("answers FALSE when the condition is false, and the value when it is true", () => {
    assert.equal(formulaValue('=IF(1>2,"High")'), false);
    assert.equal(formulaValue("=IF(TRUE,1)"), 1);
    assert.equal(valueBelow([[12]], '=IF(A1>10,"High")'), "High");
    assert.equal(valueBelow([[5]], '=IF(A1>10,"High")'), false);
  });

  it("answers 0 for a value written empty, and FALSE only for one left out", () => {
    assert.equal(formulaValue("=IF(TRUE,)"), 0);
    assert.equal(formulaValue("=IF(FALSE,1,)"), 0);
    assert.equal(formulaValue("=IF(FALSE,1)"), false);
  });

  it("still needs a condition and a value, and takes no fourth argument", () => {
    assert.equal(formulaValue("=IF(TRUE)"), "#ERROR!");
    assert.equal(formulaValue("=IF(TRUE,1,2,3)"), "#ERROR!");
  });

  it("passes an error in the condition through", () => {
    assert.equal(formulaValue("=IF(1/0,1)"), "#DIV/0!");
  });
});
