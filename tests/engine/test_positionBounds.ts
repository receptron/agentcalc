// A position before the first one a function takes is #VALUE!, as Excel answers: VLOOKUP and HLOOKUP
// below 1, INDEX below 0 (0 is the whole line); past the table it stays #REF!. REPLACE refuses a start
// before the first character and a negative count, and truncates each position on its own (#372).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { positionOutsideError } from "../../src/engine/formulaRefs.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";

const ROWS = [
  [1, 2],
  [3, 4],
];

describe("positionOutsideError", () => {
  it("is #VALUE! before the first position and #REF! past the end", () => {
    assert.equal(positionOutsideError(0, "lookup").code, "#VALUE!");
    assert.equal(positionOutsideError(0.5, "lookup").code, "#VALUE!");
    assert.equal(positionOutsideError(-1, "index").code, "#VALUE!");
    assert.equal(positionOutsideError(-0.5, "index").code, "#REF!");
    assert.equal(positionOutsideError(9, "lookup").code, "#REF!");
    assert.equal(positionOutsideError(9, "index").code, "#REF!");
  });
});

describe("lookups", () => {
  it("VLOOKUP and HLOOKUP below 1 are #VALUE!, past the table #REF!", () => {
    assert.equal(valueBelow(ROWS, "=VLOOKUP(1,A1:B2,0,FALSE)"), "#VALUE!");
    assert.equal(valueBelow(ROWS, "=HLOOKUP(1,A1:B2,-1,FALSE)"), "#VALUE!");
    assert.equal(valueBelow(ROWS, "=VLOOKUP(1,A1:B2,3,FALSE)"), "#REF!");
    assert.equal(valueBelow(ROWS, "=VLOOKUP(1,A1:B2,2,FALSE)"), 2);
  });

  it("INDEX below 0 is #VALUE!, 0 the whole line, past the table #REF!", () => {
    assert.equal(valueBelow(ROWS, "=INDEX(A1:B2,-1,1)"), "#VALUE!");
    assert.equal(valueBelow(ROWS, "=INDEX(A1:B2,3,-1)"), "#VALUE!");
    assert.equal(valueBelow(ROWS, "=INDEX(A1:B2,3,1)"), "#REF!");
    assert.equal(valueBelow(ROWS, "=SUM(INDEX(A1:B2,0,1))"), 4);
  });
});

describe("REPLACE", () => {
  it("refuses a start before the text and a negative count", () => {
    ['=REPLACE("abc",0,1,"X")', '=REPLACE("abc",-1,1,"X")', '=REPLACE("abc",1,-1,"X")'].forEach((formula) =>
      assert.equal(formulaValue(formula), "#VALUE!", formula),
    );
  });

  it("truncates each position on its own", () => {
    assert.equal(formulaValue('=REPLACE("abcd",1.9,0.5,"X")'), "Xabcd");
    assert.equal(formulaValue('=REPLACE("abcd",1.9,1.9,"X")'), "Xbcd");
  });

  it("still inserts, replaces and appends", () => {
    assert.equal(formulaValue('=REPLACE("abc",2,0,"X")'), "aXbc");
    assert.equal(formulaValue('=REPLACE("abc",2,1,"X")'), "aXc");
    assert.equal(formulaValue('=REPLACE("abc",5,1,"X")'), "abcX");
  });
});
