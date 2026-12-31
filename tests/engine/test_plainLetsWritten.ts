// Which LETs a text is read with as the plain reference they pass, and which are left as written.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { withPlainLetsWritten } from "../../src/engine/plainLetsWritten.ts";

// LET's registered bounds: a name, a value and a calculation at least, at most this many arguments.
const LET_LEAST = 3;
const LET_MOST = 253;
const takes = (count: number): boolean => count >= LET_LEAST && count <= LET_MOST;

describe("withPlainLetsWritten", () => {
  it("writes a LET passing a plain reference as that reference in brackets", () => {
    [
      ["IF(RAND()<0.5,LET(x,A1:A3,x),1)", "IF(RAND()<0.5,(A1:A3),1)"],
      ["SUM(LET(x,A1:A3,y,x,y))", "SUM((A1:A3))"],
      ["SUM(LET( x , A1:A3 , x ))", "SUM((A1:A3))"],
      ["SUM(let(x,$A$1:$A$3,x))", "SUM(($A$1:$A$3))"],
      ["SUM(LET(x,A1,B2))", "SUM((B2))"],
      ["SUM(LET(x,S!A1:A3,x))", "SUM((S!A1:A3))"],
      ["LET(x,A1,x)+LET(y,B1,y)", "(A1)+(B1)"],
      ['IF(RAND()<0.5,LET(x,A1,x),"LET(x,A1,x)")', 'IF(RAND()<0.5,(A1),"LET(x,A1,x)")'],
      // The inner LET is written in; the outer one then binds a bracketed reference, which it does not pass by its text.
      ["LET(x,LET(y,A1,y),x)", "LET(x,(A1),x)"],
    ].forEach(([written = "", read = ""]) => assert.equal(withPlainLetsWritten(written, takes), read, written));
  });

  it("leaves any other LET as written", () => {
    [
      "",
      "SUM(A1:A3)",
      "LET(x,1,x)",
      "LET(x,A1:A3,x+1)",
      "LET(x,A1:A3,IF(RAND()<0.5,x,1))",
      "LET(x,RAND(),x)",
      "LET(x,A1,y)",
      "LET(x,A1)",
      "LET(x,A1,y,A2)",
      "LET (x,A1,x)",
      "LET(A1,A1,A1)",
      "LET(TRUE,A1,TRUE)",
      "LET(x,A1,x",
      "S!LET(x,A1,x)",
      "LAMBDA(x,x)(A1)",
      "MYLET(x,A1,x)",
      "LET(x,XFE1,x)",
      '"LET(x,A1,x)"',
      "(1)LET(x,A1,x)",
      "1%LET(x,A1,x)",
      "{1}LET(x,A1,x)",
      "1 LET(x,A1,x)",
      '"a" LET(x,A1,x)',
      "LET(x,A1,x):A3",
      "A3:LET(x,A1,x)",
      "LET(x,A1,x) A2",
      "LET(x,A1,x)%",
    ].forEach((text) => assert.equal(withPlainLetsWritten(text, takes), text, text));
  });

  it("leaves a LET past the count LET takes", () => {
    assert.equal(
      withPlainLetsWritten("LET(x,A1,x)", (count) => count > LET_LEAST),
      "LET(x,A1,x)",
    );
  });
});
