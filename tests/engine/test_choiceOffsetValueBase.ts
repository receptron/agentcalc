// An OFFSET whose base writes no reference (`1/0`, `1`, `NA()`), chosen by IF or CHOOSE at a range place, answers
// OFFSET's error there, as the OFFSET alone and its LET-bound form do (#814). A base that draws, a draw handed to a helper
// and a formula naming a sheet keep main's reading.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

const VALUE_BASES = ["1/0", "1", "NA()", '"x"', "ABS(-1)/0", "-1", "CHOOSE(1,1/0,1)", "IF(TRUE,1/0,1)", "IF(FALSE,1,NA())"];
const DRAWN = [0.3, 0.7];

/** What `formula` answers and how many draws it takes, RAND answering `DRAWN` in turn. */
const drawn = (formula: string) => withScriptedDraws(DRAWN, () => answer(formula));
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
    assert.equal(answer("=COUNTIF(IF(TRUE,OFFSET(1/0,0,0),#VALUE!),1)"), "#DIV/0!");
    assert.equal(answer("=OFFSET(INDEX(1/0,1),0,0)"), "#DIV/0!");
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

  it("settles a drawn choice of such an OFFSET as its LET-bound form, beside the draw", () => {
    assert.deepEqual(drawn("=COUNTIF(IF(RAND()>0.5,A1,OFFSET(1,0,0)),1)"), drawn("=LET(b,OFFSET(1,0,0),COUNTIF(IF(RAND()>0.5,A1,b),1))"));
    assert.deepEqual(drawn("=COUNTIF(IF(RAND()>0.5,A1,OFFSET(1,0,0)),1)"), { answer: "#VALUE!", draws: 1 });
    assert.deepEqual(drawn("=COUNTIF(IF(RAND()<0.5,A1,OFFSET(1,0,0)),1)"), { answer: 1, draws: 1 });
    assert.deepEqual(drawn("=COUNTBLANK(IF(TRUE,1/0,OFFSET(1,0,0)+RAND()))"), { answer: "#DIV/0!", draws: 0 });
    assert.deepEqual(drawn("=COUNTBLANK(IF(TRUE,1/0,OFFSET(1,0,0)+RAND()))"), drawn("=LET(b,OFFSET(1,0,0),COUNTBLANK(IF(TRUE,1/0,b+RAND())))"));
    assert.deepEqual(drawn("=COUNTIF(IF(RAND()>0.5,A1,OFFSET(1,0,0)),RAND())"), drawn("=LET(b,OFFSET(1,0,0),COUNTIF(IF(RAND()>0.5,A1,b),RAND()))"));
  });

  it("keeps main's reading where a draw is handed to a helper or a sheet is named", () => {
    assert.deepEqual(drawn('=COUNTIF(IF(FALSE,OFFSET(1/0,0,0),A1+REDUCE(1,{100},RANDBETWEEN)),1)&"|"&RAND()'), { answer: "0|0.3", draws: 2 });
    assert.deepEqual(drawn("=SUMIF(IF(TRUE,OFFSET(REDUCE(1,{100},RANDBETWEEN),0,0),A1),1)").answer, 0);
    assert.deepEqual(drawn('=COUNTIF(IF(FALSE,OFFSET(1/0,0,0),A1+REDUCE(1,{100},SAMPLE)),1)&"|"&RAND()'), { answer: "0|0.3", draws: 1 });
    assert.equal(answer("=COUNTIF(IF(TRUE,OFFSET(1/0,0,0),Missing!A1),1)"), 0);
    assert.deepEqual(drawn("=COUNTBLANK(IF(TRUE,1/0,OFFSET(RAND(),0,0)))"), { answer: 0, draws: 0 });
    assert.deepEqual(drawn("=COUNTIF(IF(TRUE,OFFSET(IF(TRUE,REDUCE(1,{100},RANDBETWEEN),1),0,0),1),1)"), { answer: "#VALUE!", draws: 1 });
    assert.deepEqual(drawn("=OFFSET(IF(TRUE,REDUCE(1,{100},RANDBETWEEN),1),0,0)"), { answer: "#VALUE!", draws: 1 });
  });
});
