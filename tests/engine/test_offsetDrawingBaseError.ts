// OFFSET whose base is a drawn table (a calculation that draws and can answer no reference) answers the base's error, or
// #VALUE!, drawn once in the call's own turn, as the same base drawing nothing answers; read ahead of that turn it is left
// as written rather than read as #VALUE! without drawing.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

/** RAND's answers in turn. */
const SCRIPT = [0.3, 0.8, 0.6];

/** What `formula` (no `=`) answers on passedReferenceSheet, RAND answering SCRIPT, and the draws that one run took. */
const measured = (formula: string): [unknown, number] => {
  const { answer: answered, draws } = withScriptedDraws(SCRIPT, () => answer(`=${formula}`));
  return [answered, draws];
};

/** `formula` with each RAND() replaced by a call answering alike. */
const drawless = (formula: string): string => formula.replaceAll("RAND()", "ABS(0.4)");

describe("an OFFSET whose base is a drawn table answers as the base drawing nothing does", () => {
  const cases: readonly (readonly [string, unknown, number])[] = [
    ["OFFSET(RAND()/0,0,0)", "#DIV/0!", 1],
    ["ROWS(OFFSET(RAND()/0,0,0))", "#DIV/0!", 1],
    ["SUM(OFFSET(RAND()/0,0,0))", "#DIV/0!", 1],
    ["COUNTIF(OFFSET(RAND()/0,0,0),1)", "#DIV/0!", 1],
    ["COUNTBLANK(OFFSET(RAND()/0,0,0))", "#DIV/0!", 1],
    ["OFFSET(RAND(),0,0)", "#VALUE!", 1],
    ["OFFSET(NA()+RAND(),0,0)", "#N/A", 0],
    ["OFFSET(OFFSET(RAND()/0,0,0),0,0)", "#DIV/0!", 1],
    ["OFFSET(OFFSET(OFFSET(RAND()/0,0,0),0,0),0,0)", "#DIV/0!", 1],
    ["OFFSET(RAND()/0,RAND(),0)", "#DIV/0!", 1],
    ["OFFSET(OFFSET(RAND()/0,RAND(),0),0,0)", "#DIV/0!", 1],
    ["IFNA(OFFSET(RAND()/0,0,0)+1,1)", "#DIV/0!", 1],
    ["ISERROR(OFFSET(RAND()/0,0,0)+1)", true, 1],
    ["NA()+OFFSET(RAND()/0,0,0)", "#N/A", 0],
    ["OFFSET(RAND()/0,1/0,0)", "#DIV/0!", 1],
    ["IF(FALSE,OFFSET(RAND()/0,0,0),1)", 1, 0],
  ];
  cases.forEach(([formula, expected, draws]) => {
    it(formula, () => {
      assert.deepEqual(measured(formula), [expected, draws]);
      assert.equal(measured(drawless(formula))[0], expected);
    });
  });

  it("answers RANDARRAY(0)'s #CALC!, drawn once", () => assert.deepEqual(measured("OFFSET(RANDARRAY(0),0,0)"), ["#CALC!", 1]));
});

describe("its draw comes in written order", () => {
  it("after a draw written before it, before one written after it", () => {
    assert.deepEqual(measured("RAND()+IFERROR(OFFSET(RAND()/0,0,0),5)"), [5.3, 2]);
    assert.deepEqual(measured("IFERROR(OFFSET(RAND()/0,0,0),5)+RAND()"), [5.8, 2]);
    assert.deepEqual(measured("IFERROR(OFFSET(RAND()/0,0,0),RAND())"), [0.8, 2]);
    assert.deepEqual(measured("IFERROR(OFFSET(RAND()/0,0,0)+1,RAND())"), [0.8, 2]);
  });
});

describe("a held choice over it answers its error", () => {
  // The same choice over a base drawing nothing answers 0 there, which ROWS and COUNTIF over the OFFSET alone do not.
  ["COUNTIF(IF(TRUE,OFFSET(RAND()/0,0,0),1),1)", "COUNTIF(CHOOSE(1,OFFSET(RAND()/0,0,0),1),1)"].forEach((formula) => {
    it(formula, () => assert.deepEqual(measured(formula), ["#DIV/0!", 1]));
  });
});

describe("at a range place before a later error it is read first, as bound by LET", () => {
  [
    ["SUMIF(OFFSET(RANDARRAY(0),0,0),1,#REF!)", "LET(b,OFFSET(RANDARRAY(0),0,0),SUMIF(b,1,#REF!))", "#CALC!", 1],
    ["XLOOKUP(1,OFFSET(RANDARRAY(0),0,0),#REF!)", "LET(b,OFFSET(RANDARRAY(0),0,0),XLOOKUP(1,b,#REF!))", "#CALC!", 1],
    ["SUMIF(RANDARRAY(0),1,OFFSET(RANDARRAY(0),0,0))", "LET(a,RANDARRAY(0),b,OFFSET(RANDARRAY(0),0,0),SUMIF(a,1,b))", "#CALC!", 2],
    ["SUMIF(OFFSET(OFFSET(RAND()/0,0,0),0,0),1,#REF!)", "LET(b,OFFSET(OFFSET(RAND()/0,0,0),0,0),SUMIF(b,1,#REF!))", "#DIV/0!", 1],
    ["SUMIF(OFFSET(RAND()/0,RAND(),0),1,#REF!)", "LET(b,OFFSET(RAND()/0,RAND(),0),SUMIF(b,1,#REF!))", "#DIV/0!", 1],
  ].forEach(([formula, letForm, expected, draws]) => {
    it(String(formula), () => {
      assert.deepEqual(measured(String(formula)), [expected, draws]);
      assert.deepEqual(measured(String(letForm)), [expected, draws]);
    });
  });
});

describe("other readings stay as they were", () => {
  it("a range ending at it is left to the range's own reading, inside a catcher too", () => {
    assert.deepEqual(measured("SUM(A1:OFFSET(RAND()/0,0,0))"), ["#VALUE!", 0]);
    assert.deepEqual(measured("IFERROR(A1:OFFSET(RAND()/0,0,0),RAND())"), [0.3, 1]);
    assert.deepEqual(measured("IFERROR(OFFSET(RAND()/0,0,0):A1,RAND())"), [0.3, 1]);
  });
  it("a base that may answer a reference is followed to it", () => {
    assert.deepEqual(measured("ISREF(OFFSET(XLOOKUP(1,A1:A3,B1:B3,RAND()),0,0))"), [true, 0]);
  });
  it("after a draw handed by name, a drawing sum range reads as another drawing calculation there", () => {
    // Both lose the range's error there (#644), so only the answer is compared with the choice; the draws are the table's.
    const formula = "SUMIF(REDUCE(1,{100},RANDBETWEEN),1,OFFSET(RANDARRAY(2),0,0))";
    assert.equal(measured(formula)[0], measured("SUMIF(REDUCE(1,{100},RANDBETWEEN),1,IF(RAND()<2,NA()))")[0]);
    assert.deepEqual(measured(formula), measured("SUMIF(REDUCE(1,{100},RANDBETWEEN),1,RANDARRAY(2))"));
  });

  it("after an earlier error in SUM it answers as TRIMRANGE over the same calculation does", () => {
    assert.deepEqual(measured("SUM(NA(),OFFSET(RAND()/0,0,0))"), measured("SUM(NA(),TRIMRANGE(RAND()/0))"));
  });
});
