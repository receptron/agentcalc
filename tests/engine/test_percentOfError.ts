// A `%` written after an error value (#383): the error is the operand, whole. Its `#`, `/` and `!` are
// no name characters, so `=#NUM!%` divided only `NUM!` and the formula came back as broken text.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { percentAsDivision } from "../../src/engine/percentOperator.ts";
import { errorStartBefore } from "../../src/engine/errorLiterals.ts";
import { SPREADSHEET_ERRORS } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";

describe("errorStartBefore", () => {
  it("finds the error value that ends the text, in any case", () => {
    assert.equal(errorStartBefore("1+#N/A"), 2);
    assert.equal(errorStartBefore("#div/0!"), 0);
    assert.equal(errorStartBefore("#NUM"), -1);
    assert.equal(errorStartBefore("A1"), -1);
    assert.equal(errorStartBefore(""), -1);
  });
});

describe("a % after an error value", () => {
  it("divides the whole error", () => {
    assert.equal(percentAsDivision("#N/A%"), "(#N/A/100)");
    assert.equal(percentAsDivision("1+#DIV/0!%"), "1+(#DIV/0!/100)");
  });

  it("answers that error, for every error value", () => {
    SPREADSHEET_ERRORS.forEach((code) => {
      assert.equal(formulaValue(`=${code}%`), code, code);
      assert.equal(formulaValue(`=1+${code}%*2`), code, code);
      assert.equal(formulaValue(`=-${code.toLowerCase()}%`), code, code);
    });
  });

  it("leaves a % after a reference, a number and an error held in a cell as it was", () => {
    assert.equal(valueBelow([[50]], "=A1%"), 0.5);
    assert.equal(formulaValue("=50%%"), 0.005);
    assert.equal(valueBelow([["=NA()"]], "=A1%"), "#N/A");
    assert.equal(formulaValue('="#N/A%"'), "#N/A%");
  });
});
