// An error value written in a formula is that error, as in Excel: `=IFERROR(#N/A,1)` is 1 and
// `=#DIV/0!+1` is #DIV/0!. It used to read as text, or the formula came back as its own text.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { firstWrittenError, loneWrittenError } from "../../src/engine/errorLiterals.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";

describe("firstWrittenError", () => {
  it("finds the first error value written outside string literals", () => {
    assert.equal(firstWrittenError("1+#N/A"), "#N/A");
    assert.equal(firstWrittenError("#DIV/0!+#N/A"), "#DIV/0!");
    assert.equal(firstWrittenError('"#N/A"&#REF!'), "#REF!");
    assert.equal(firstWrittenError("(#num!)*2"), "#NUM!");
    assert.equal(firstWrittenError("#NAME?"), "#NAME?");
  });

  it("finds none in text, a spill reference or a lone #", () => {
    assert.equal(firstWrittenError('"#N/A"'), undefined);
    assert.equal(firstWrittenError("'#N/A'!A1"), undefined);
    assert.equal(firstWrittenError('"a\\"#N/A"'), undefined);
    assert.equal(firstWrittenError("A1#"), undefined);
    assert.equal(firstWrittenError("#NA"), undefined);
    assert.equal(firstWrittenError("#"), undefined);
    assert.equal(firstWrittenError(""), undefined);
  });
});

describe("loneWrittenError", () => {
  it("is the error a formula is and nothing else, in any case and brackets", () => {
    assert.equal(loneWrittenError("#N/A"), "#N/A");
    assert.equal(loneWrittenError(" ((#n/a)) "), "#N/A");
    assert.equal(loneWrittenError("#VALUE!"), "#VALUE!");
  });

  it("is undefined for anything more", () => {
    assert.equal(loneWrittenError("#N/A+1"), undefined);
    assert.equal(loneWrittenError('"#N/A"'), undefined);
    assert.equal(loneWrittenError("#N/Ax"), undefined);
  });
});

describe("an error written in a formula", () => {
  it("is the formula's answer alone", () => {
    assert.equal(formulaValue("=ISNA(#N/A)"), true);
    assert.equal(formulaValue("=ISERROR(#VALUE!)"), true);
    assert.equal(formulaValue("=ISNA((#n/a))"), true);
    assert.equal(formulaValue("=ERROR.TYPE(#REF!)"), 4);
  });

  it("is caught by IFERROR and IFNA", () => {
    assert.equal(formulaValue("=IFERROR(#N/A,1)"), 1);
    assert.equal(formulaValue("=IFNA(#N/A,1)"), 1);
    assert.equal(formulaValue("=IFNA(#DIV/0!,1)"), "#DIV/0!");
  });

  it("poisons the expression it stands in", () => {
    assert.equal(formulaValue("=#DIV/0!+1"), "#DIV/0!");
    assert.equal(formulaValue("=1+(#NUM!)"), "#NUM!");
    assert.equal(formulaValue('="a"&#N/A'), "#N/A");
    assert.equal(formulaValue("=#N/A=1"), "#N/A");
    assert.equal(formulaValue("=SUM(1,#N/A)"), "#N/A");
    assert.equal(formulaValue("=ISNA(1+#N/A)"), true);
  });

  it("is chosen by IF as any other value", () => {
    assert.equal(valueBelow([[""]], '=ISNA(IF(A1="",#N/A,A1))'), true);
    assert.equal(valueBelow([[5]], '=IF(A1="",#N/A,A1)'), 5);
  });

  it("stays text inside a string literal", () => {
    assert.equal(formulaValue('=ISTEXT("#N/A")'), true);
    assert.equal(formulaValue('=ISNA("#N/A")'), false);
    assert.equal(formulaValue('="#N/A"&"!"'), "#N/A!");
  });
});
