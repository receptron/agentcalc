// An OFFSET whose base writes no reference (`1/0`, `1`, `NA()`), chosen by IF or CHOOSE at a range place, answers
// OFFSET's error there, as the OFFSET alone and its LET-bound form do (#814).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { answer } from "./passedReferenceSheet.ts";

const VALUE_BASES = ["1/0", "1", "NA()", '"x"', "ABS(-1)/0", "-1"];
const CHOOSERS = (offset: string): string[] => [`IF(TRUE,${offset},1)`, `CHOOSE(1,${offset},1)`, `IF(TRUE,${offset})`, `IF(FALSE,1,${offset})`];
const READERS = (range: string): string[] => [
  `COUNTIF(${range},1)`,
  `SUMIF(${range},1)`,
  `COUNTIFS(${range},1)`,
  `MATCH(1,${range},0)`,
  `SUMIFS(A1:A2,${range},1)`,
];

describe("a choice of an OFFSET over a base writing no reference, at a range place", () => {
  it("answers the issue's rows with OFFSET's error", () => {
    assert.equal(answer("=COUNTIF(IF(TRUE,OFFSET(1/0,0,0),1),1)"), "#DIV/0!");
    assert.equal(answer("=COUNTIF(CHOOSE(1,OFFSET(1/0,0,0),1),1)"), "#DIV/0!");
    assert.equal(answer("=COUNTIF(IF(TRUE,OFFSET(1,0,0),1),1)"), "#VALUE!");
  });

  it("answers as the OFFSET bound by LET, for every reader, choice and base", () => {
    VALUE_BASES.forEach((base) => {
      const offset = `OFFSET(${base},0,0)`;
      const written = CHOOSERS(offset).flatMap(READERS);
      const bound = CHOOSERS("b").flatMap(READERS);
      written.forEach((formula, at) => assert.equal(answer(`=${formula}`), answer(`=LET(b,${offset},${bound[at]})`), formula));
    });
  });

  it("keeps reading an OFFSET whose base may name a reference as the reference it names", () => {
    assert.equal(answer("=COUNTIF(IF(TRUE,OFFSET(A1,0,0),1),1)"), 1);
    assert.equal(answer("=COUNTIF(IF(TRUE,OFFSET(IF(TRUE,A1),0,0),1),1)"), 1);
    assert.equal(answer("=COUNTIF(IF(FALSE,OFFSET(1/0,0,0),A1:A2),1)"), 1);
  });
});
