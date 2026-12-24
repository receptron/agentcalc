// A choosing call whose deciding argument draws keeps the reference it chooses: the decision is drawn once and held, as
// LET holds the value it binds, so `ISBLANK(IF(RAND()<2,A11,A1))` is TRUE as `LET(t,RAND()<2,ISBLANK(IF(t,A11,A1)))` is
// (#228). XLOOKUP's unused if_not_found draws nothing while the reference it picks is read.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { drawMeasure } from "./drawnPosition.ts";
import { decisionHeld, drawnDecision, topLevelCalls } from "../../src/engine/heldDecisions.ts";

/** What `formula` (no `=`) answers, and the draw a RAND() after it takes, read past an error the formula answers. */
const measured = drawMeasure((formula) => `IFERROR(${formula},"E")`);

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
  ["SUM(IF($,A1,B1)*{1,1})", "RAND()<0.5"],
  ["SUM(IF($,A1,B1)+A1:A3)", "RAND()>0.5"],
  ["RAND()+IF($,A1,B1)", "RAND()<0.5"],
  ["RAND()&IF($,A11,A1)", "RAND()>0.5"],
  ["ISBLANK(IF($,IFERROR(A11,5),5))", "RAND()<2"],
  ["ISREF(IF($,IFNA(A11,5),5))", "RAND()<2"],
  ["LET(x,IF($,A11,(A1,B1)),ISBLANK(x))", "RAND()<0.5"],
  ["LET(x,IF($,A11,(A1,B1)),ISBLANK(x))", "RAND()>0.5"],
  ["ISBLANK(IFERROR($,A2))", "IF(RAND()<0.5,A11,A1)"],
  ["ISREF(IFNA($,A2))", "IF(RAND()>0.5,A11,A1)"],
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

  it("draws anew in each LAMBDA call", () => {
    assert.deepEqual(measured("SUM(--MAP({1,2},LAMBDA(x,ISBLANK(IF(RAND()<0.5,A11,A1)))))"), [1, 2]);
  });

  it("draws a choice that answers only values in its turn, as before", () => {
    ["IFS($,5,A1,6)", "SWITCH($,A1,5,6)", "IF($,INDEX(A1:A3,1)+1,5)"].forEach((choice) =>
      assert.deepEqual(measured(`SUM(RAND(),${choice.replace("$", "RAND()<2")})`), measured(`SUM(RAND(),LET(t,RAND()<2,${choice.replace("$", "t")}))`), choice),
    );
  });

  it("draws nothing where the call fails before reading the choice", () => {
    ["SUM(XX!A1,IF(RAND()<0.5,A1,A2))", "EDATE(TRUE,IF(RAND()<0.5,A1,A2))", "ISREF(IF(RAND()<0.5,A1,A2),1)"].forEach((formula) =>
      assert.equal(measured(formula)[1], 0, formula),
    );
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
      ["IF(RAND()<2,LET(x,A1,x),2)", "RAND()<2", "IF(X,LET(x,A1,x),2)"],
      ["IF(RAND()<2,IFERROR(A11,5),5)", "RAND()<2", "IF(X,IFERROR(A11,5),5)"],
      ["SWITCH(RAND(),1,2,A1)", "RAND()", "SWITCH(X,1,2,A1)"],
      ["IFERROR(IF(RAND()<2,A11,A1),A2)", "IF(RAND()<2,A11,A1)", "IFERROR(X,A2)"],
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
      "IF(RAND()<2,INDEX(A1:A3,RANDBETWEEN(1,3)),A1)",
      "IFS(RAND()>2,A1,RAND()<2,A11)",
      "IFS(RAND()<2,5,A1,6)",
      "SWITCH(RAND()<2,A1,5,6)",
      "IF(RAND()<2,INDEX(A1:A3,1)+1,5)",
      "IF(RAND()<2,LET(x,A1,5),6)",
      "IFERROR(IF(TRUE,B1,RAND()),1)",
      "IFNA(INDEX(A1:A3,RANDBETWEEN(1,3)),A1)",
    ].forEach((text) => assert.equal(drawnDecision(text, reader), null, text));
  });
});

describe("decisionHeld", () => {
  const reader = { isBuiltIn: (): boolean => true, namesMissingSheet: (): boolean => false };
  const values: string[] = [];
  const holding = { evaluate: (text: string): string => (values.push(text), text), hold: (value: unknown): string => `H(${String(value)})` };

  it("holds the deciding argument, and a deciding choice's own decision in its place", () => {
    assert.equal(decisionHeld("IF(RAND()<2,A11,A1)", reader, holding), "IF(H(RAND()<2),A11,A1)");
    assert.equal(decisionHeld("IFERROR(IF(RAND()<2,A11,A1),A2)", reader, holding), "IFERROR(IF(H(RAND()<2),A11,A1),A2)");
    assert.deepEqual(values, ["RAND()<2", "RAND()<2"]);
  });

  it("leaves any other text as written", () => {
    ["IF(TRUE,A1,A2)", "SUM(RAND())", ""].forEach((text) => assert.equal(decisionHeld(text, reader, holding), text));
  });
});

describe("topLevelCalls", () => {
  const texts = (formula: string): string[] => topLevelCalls(formula).map(({ start, end }) => formula.slice(start, end));

  it("finds the calls outside every bracket, in order", () => {
    assert.deepEqual(texts('RAND()+IF(RAND()<2,A1,"(")&Sheet2!A1&T.TEST(A1:A2,B1:B2,1,1)'), ["RAND()", 'IF(RAND()<2,A1,"(")', "T.TEST(A1:A2,B1:B2,1,1)"]);
  });

  it("leaves out calls in brackets, beside a range operator, and unclosed", () => {
    ["(IF(RAND()<2,A1))", "A1:INDEX(A1:A3,2)", "INDEX(A1:A3,2) : A5", "IF(RAND()<2,A1", "{1,2}", ""].forEach((formula) =>
      assert.deepEqual(texts(formula), [], formula),
    );
  });
});
