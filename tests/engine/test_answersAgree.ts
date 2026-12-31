// answersAgree.ts: when a call's answer and the reference it passes agree, errors excluded or included.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answersAgree, answersAgreeErrorsIncluded } from "../../src/engine/answersAgree.ts";
import { BLANK_ELEMENT } from "../../src/engine/blankElement.ts";
import { NA_ERROR, DIV_ZERO_ERROR, NUM_ERROR, SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";

describe("answersAgree", () => {
  it("agrees on one value, or a table of the same shape, cell by cell", () => {
    assert.equal(answersAgree(12, 12), true);
    assert.equal(answersAgree("t", "t"), true);
    assert.equal(answersAgree(BLANK_ELEMENT, BLANK_ELEMENT), true);
    assert.equal(answersAgree([[1, 2]], [[1, 2]]), true);
  });

  it("disagrees on another value, shape or kind, any error, and no answer", () => {
    assert.equal(answersAgree(12, 13), false);
    assert.equal(answersAgree(0, -0), false);
    assert.equal(answersAgree(0, ""), false);
    assert.equal(answersAgree([[12]], 12), false);
    assert.equal(answersAgree(12, [[12]]), false);
    assert.equal(answersAgree([[1, 2]], [[1], [2]]), false);
    assert.equal(answersAgree([[1, 2]], [[1, 3]]), false);
    assert.equal(answersAgree(NA_ERROR, NA_ERROR), false);
    assert.equal(answersAgree([[NA_ERROR]], [[NA_ERROR]]), false);
    assert.equal(answersAgree(Number.NaN, Number.NaN), false);
    assert.equal(answersAgree(null, 12), false);
    assert.equal(answersAgree(12, null), false);
  });
});

describe("answersAgreeErrorsIncluded", () => {
  it("agrees as answersAgree does, and on errors of one code, a number that is not finite read as #NUM!", () => {
    assert.equal(answersAgreeErrorsIncluded(12, 12), true);
    assert.equal(answersAgreeErrorsIncluded(NA_ERROR, NA_ERROR), true);
    assert.equal(answersAgreeErrorsIncluded([[NA_ERROR, 1]], [[NA_ERROR, 1]]), true);
    assert.equal(answersAgreeErrorsIncluded(new SpreadsheetError("#N/A"), NA_ERROR), true);
    assert.equal(answersAgreeErrorsIncluded(Number.NaN, Number.POSITIVE_INFINITY), true);
    assert.equal(answersAgreeErrorsIncluded(NUM_ERROR, Number.NEGATIVE_INFINITY), true);
  });

  it("disagrees on another error, an error beside a value, another shape and no answer", () => {
    assert.equal(answersAgreeErrorsIncluded(NA_ERROR, DIV_ZERO_ERROR), false);
    assert.equal(answersAgreeErrorsIncluded([[NA_ERROR]], [[DIV_ZERO_ERROR]]), false);
    assert.equal(answersAgreeErrorsIncluded([[NA_ERROR, 1]], [[NA_ERROR, 2]]), false);
    assert.equal(answersAgreeErrorsIncluded([[NA_ERROR], [1]], [[NA_ERROR]]), false);
    assert.equal(answersAgreeErrorsIncluded([[NA_ERROR]], [[NA_ERROR], [1]]), false);
    assert.equal(answersAgreeErrorsIncluded([[NA_ERROR, 1]], [[NA_ERROR]]), false);
    assert.equal(answersAgreeErrorsIncluded([[NA_ERROR]], [[NA_ERROR, 1]]), false);
    assert.equal(answersAgreeErrorsIncluded([[NA_ERROR], [1]], [[NA_ERROR], [2]]), false);
    assert.equal(answersAgreeErrorsIncluded(NA_ERROR, "#N/A"), false);
    assert.equal(answersAgreeErrorsIncluded("#N/A", NA_ERROR), false);
    assert.equal(answersAgreeErrorsIncluded(Number.NaN, DIV_ZERO_ERROR), false);
    assert.equal(answersAgreeErrorsIncluded([[NA_ERROR]], NA_ERROR), false);
    assert.equal(answersAgreeErrorsIncluded(null, NA_ERROR), false);
  });
});
