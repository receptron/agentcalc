// A text function over a cell holding an error answers that error (#220). The error arrived as a
// value and was read as its text, so LEN answered 7 for a #DIV/0! cell and CONCATENATE "a#DIV/0!".

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valueBelow } from "./formulaAnswers.ts";

// A1 holds an error, B1 text, C1 a number: each formula reads A1 in one of its arguments.
const ROWS = [["=1/0", "Hello", 2]];
const OVER_ERROR = [
  "=LEN(A1)",
  "=LEFT(A1,2)",
  "=LEFT(B1,A1)",
  "=RIGHT(A1)",
  "=MID(B1,A1,1)",
  "=MID(B1,1,A1)",
  "=UPPER(A1)",
  "=LOWER(A1)",
  "=PROPER(A1)",
  "=TRIM(A1)",
  '=CONCATENATE("a",A1)',
  "=CONCAT(B1,A1)",
  '=SUBSTITUTE(A1,"#","x")',
  '=SUBSTITUTE(B1,"l","L",A1)',
  '=REPLACE(B1,A1,1,"x")',
  '=FIND("e",A1)',
  "=SEARCH(A1,B1)",
  '=TEXT(A1,"0")',
  "=VALUE(A1)",
  "=EXACT(A1,B1)",
];

describe("text functions over an error cell", () => {
  it("answer the error, whichever argument holds it", () => {
    OVER_ERROR.forEach((formula) => assert.equal(valueBelow(ROWS, formula), "#DIV/0!", formula));
  });

  it("answer an error IFERROR and ISERROR-style checks see as one", () => {
    assert.equal(valueBelow(ROWS, '=IFERROR(LEN(A1),"caught")'), "caught");
    assert.equal(valueBelow(ROWS, '=IFERROR(CONCATENATE("a",A1),"caught")'), "caught");
    assert.equal(valueBelow(ROWS, "=LEN(A1)+1"), "#DIV/0!");
  });

  it("read text that only spells an error as text", () => {
    assert.equal(valueBelow([["#DIV/0!"]], "=LEN(A1)"), 7);
    assert.equal(valueBelow([["#N/A"]], '=CONCATENATE("a",A1)'), "a#N/A");
  });

  it("answer as before over cells without an error", () => {
    assert.equal(valueBelow(ROWS, "=LEN(B1)"), 5);
    assert.equal(valueBelow(ROWS, "=LEFT(B1,C1)"), "He");
    assert.equal(valueBelow(ROWS, '=CONCATENATE(B1,"-",C1)'), "Hello-2");
    assert.equal(valueBelow(ROWS, '=SUBSTITUTE(B1,"l","L",C1)'), "HelLo");
  });
});
