// A choosing call whose deciding argument draws keeps the reference it chooses: the decision is drawn once and held, as
// LET holds the value it binds, so `ISBLANK(IF(RAND()<2,A11,A1))` is TRUE as `LET(t,RAND()<2,ISBLANK(IF(t,A11,A1)))` is
// (#228). XLOOKUP's unused if_not_found draws nothing while the reference it picks is read.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";
import { drawnDecision } from "../../src/engine/heldDecisions.ts";

const SEPARATOR = "|";
const DRAWS_SEEN = 40;
const FIRST_DRAWS = String(answer(`=${Array.from({ length: DRAWS_SEEN }, () => "RAND()").join(`&"${SEPARATOR}"&`)}`)).split(SEPARATOR);

/** What `formula` (no `=`) answers, and the draw a RAND() after it takes, read past an error the formula answers. */
function measured(formula: string): [unknown, number] {
  const written = String(answer(`=IFERROR(${formula},"E")&"${SEPARATOR}"&RAND()`));
  const draw = FIRST_DRAWS.indexOf(written.slice(written.lastIndexOf(SEPARATOR) + 1));
  assert.ok(draw >= 0, `the draw after ${formula} is among the first ${DRAWS_SEEN}`);
  return [answer(`=${formula}`), draw];
}

// `$` is the drawn decision, `t` its LET name; each choice may answer A11, which is blank.
const DECISIONS: readonly (readonly [string, string])[] = [
  ["ISBLANK(IF($,A11,A1))", "RAND()<2"],
  ["ISBLANK(IF($,A11,A1))", "RAND()>2"],
  ["ISBLANK(IF($,A11,A1))", "ROWS(RANDARRAY(3))"],
  ["ISBLANK(IF($,A11,A1))", "RAND()/0"],
  ["ISBLANK(IF($,A11,A1))", "RANDARRAY(2)<2"],
  ["ISBLANK(CHOOSE($,A1,A11))", "1+(RAND()<2)"],
  ["ISBLANK(CHOOSE($,A11,A1))", "3+RAND()"],
  ["ISBLANK(IFS($,A11,TRUE,A1))", "RAND()<2"],
  ["ISBLANK(SWITCH($,0,A11,A1))", "ROUND(RAND()*0,0)"],
  ["ISBLANK(IFERROR($,A11))", "1/(RAND()>2)"],
  ["ISBLANK(IFERROR($,A11))", "1/(RAND()<2)"],
  ['IF($,A11,A1)&"!"', "RAND()<2"],
  ['CONCAT(IF($,A11,A1),"x")', "RAND()<2"],
  ["ISREF(IF($,A11,A1))", "RAND()<2"],
  ["ROW(IF($,A11,A1))", "RAND()<2"],
  ['CELL("address",IF($,B1,A1))', "RAND()<2"],
  ["COUNTBLANK(IF($,A10:A12,A1))", "RAND()<2"],
  ["SUM(IF($,A1:A3,B1:B3))", "RAND()<2"],
  ["IF($,A1:A3,B1:B3)*2", "RAND()<2"],
];

describe("a choosing call decided by a draw", () => {
  it("answers and draws as its decision bound by LET", () => {
    DECISIONS.forEach(([call, draw]) => {
      const formula = call.replace("$", draw);
      assert.deepEqual(measured(formula), measured(`LET(t,${draw},${call.replace("$", "t")})`), formula);
    });
  });

  it("answers the blank cell it chooses after one draw", () => {
    assert.deepEqual(measured("ISBLANK(IF(ROWS(RANDARRAY(3)),A11,A1))"), [true, 1]);
    assert.deepEqual(measured('IF(RAND()<2,A11,A1)&"!"'), ["!", 1]);
  });

  it("holds each decision of a formula once, in turn", () => {
    const formula = "ISBLANK(IF(RAND()<2,A11,A1))+ISBLANK(IF(RAND()<2,A1,A11))";
    assert.deepEqual(measured(formula), measured("LET(t,RAND()<2,u,RAND()<2,ISBLANK(IF(t,A11,A1))+ISBLANK(IF(u,A1,A11)))"));
    assert.deepEqual(measured("SUM(RAND(),IF(RAND()<2,A1,A2))"), measured("LET(t,RAND()<2,SUM(RAND(),IF(t,A1,A2)))"));
  });

  it("is bound by LET as the reference it chooses", () => {
    assert.deepEqual(measured("LET(t,IF(RAND()<2,A11,A1),ISBLANK(t))"), [true, 1]);
    assert.deepEqual(measured("LET(t,IF(RAND()<2,A1:A3,B1:B3),ISREF(t))"), [true, 1]);
  });

  it("draws once per LAMBDA call", () => {
    assert.deepEqual(measured("MAP({1,2},LAMBDA(x,ISBLANK(IF(RAND()<2,A11,A1))))"), measured("MAP({1,2},LAMBDA(x,LET(t,RAND()<2,ISBLANK(IF(t,A11,A1)))))"));
  });

  it("draws nothing for a choice in a branch not taken", () => {
    assert.deepEqual(measured("IF(FALSE,ISBLANK(IF(RAND()<2,A11,A1)),5)"), [5, 0]);
  });
});

describe("XLOOKUP with a drawing if_not_found", () => {
  it("answers the reference it finds without drawing", () => {
    assert.deepEqual(measured("ISREF(XLOOKUP(1,A1:A3,B1:B3,RAND()))"), [true, 0]);
    assert.deepEqual(measured("ROW(XLOOKUP(1,A1:A3,B1:B3,RAND()))"), [1, 0]);
  });

  it("draws the fallback once when it answers it", () => {
    assert.deepEqual(measured("ISREF(XLOOKUP(99,A1:A3,B1:B3,RAND()))"), [false, 1]);
    assert.deepEqual(measured("XLOOKUP(99,A1:A3,B1:B3,RAND())"), measured("LET(t,RAND(),XLOOKUP(99,A1:A3,B1:B3,t))"));
  });
});

describe("drawnDecision", () => {
  const reader = { isBuiltIn: (name: string): boolean => name !== "MYFN", namesMissingSheet: (text: string): boolean => text.startsWith("XX!") };

  it("finds a choosing call whose first argument may answer anew and whose answers may name a reference", () => {
    [
      ["IF(RAND()<2,A11,A1)", "RAND()<2", "IF(X,A11,A1)"],
      ["IFERROR(1/RAND(),A11)", "1/RAND()", "IFERROR(X,A11)"],
      ["(CHOOSE(NOW(),A1,B1))", "NOW()", "CHOOSE(X,A1,B1)"],
      ["IF(MYFN(),INDEX(A1:A3,2),1)", "MYFN()", "IF(X,INDEX(A1:A3,2),1)"],
      ["IF(RAND()<2,IF(TRUE,1,IF(1,A1)),2)", "RAND()<2", "IF(X,IF(TRUE,1,IF(1,A1)),2)"],
      ["IF(RAND()<2,LET(x,1,A1),2)", "RAND()<2", "IF(X,LET(x,1,A1),2)"],
    ].forEach(([text = "", decider, written]) => {
      const decision = drawnDecision(text, reader);
      assert.ok(decision, text);
      assert.equal(decision.decider, decider, text);
      assert.equal(decision.decidedBy("X"), written, text);
    });
  });

  it("finds nothing else", () => {
    [
      "",
      "RAND()",
      "IF(TRUE,A11,A1)",
      "IF(RAND()<2,1,2)",
      "LET(t,RAND(),A1)",
      "IF(RAND())",
      "SUM(RAND(),A1)",
      "IF(RAND()<2,A1)+1",
      'IF("RAND()",A1)',
      "IF(RAND()<2,IF(RAND()<2,5,6),6)",
      "IF(RAND()<2,IF(A1,5,6),6)",
      "IF(RAND()<2,XX!A1,A1)",
      "IF(RAND()<2,SEQUENCE(3),1)",
    ].forEach((text) => assert.equal(drawnDecision(text, reader), null, text));
  });
});
