// A MAP or BYROW over array constants whose LAMBDA draws and reads only its parameters answers a table of values, so
// AGGREGATE calculates it once, as LET binding it does; each invocation keeps its own draw, in order.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { isValueOnlyHelper } from "../../src/engine/valueOnlyHelper.ts";
import "../../src/engine/index.ts";

/** RAND's answers in turn. */
const SCRIPT = [0.3, 0.8, 0.6, 0.1, 0.9];

/** What `formula` (no `=`) answers with RAND scripted, and the draws it takes. */
const measured = (formula: string): [unknown, number] => {
  const run = withScriptedDraws(SCRIPT, () => answer(`=${formula}`));
  return [run.answer, run.draws];
};

describe("AGGREGATE over a value-only MAP or BYROW", () => {
  it("calculates the helper once, as LET binding it", () => {
    [
      ["AGGREGATE(9,4,A1:A2,MAP({1;2},LAMBDA(v,RAND())))", "LET(m,MAP({1;2},LAMBDA(v,RAND())),AGGREGATE(9,4,A1:A2,m))", 2],
      ["AGGREGATE(9,4,A1:A2,BYROW({1;2},LAMBDA(r,RAND())))", "LET(m,BYROW({1;2},LAMBDA(r,RAND())),AGGREGATE(9,4,A1:A2,m))", 2],
      ["AGGREGATE(9,6,A1:A2,MAP({1;2},LAMBDA(v,v+RAND())))", "LET(m,MAP({1;2},LAMBDA(v,v+RAND())),AGGREGATE(9,6,A1:A2,m))", 2],
      ["AGGREGATE(9,4,A1:A2,MAP({1;2},{3;4},LAMBDA(a,b,a*b+RAND())))", "LET(m,MAP({1;2},{3;4},LAMBDA(a,b,a*b+RAND())),AGGREGATE(9,4,A1:A2,m))", 2],
      ["AGGREGATE(9,4,A1:A2,MAP({1;2},LAMBDA(v,RAND())),RAND())", "LET(m,MAP({1;2},LAMBDA(v,RAND())),r,RAND(),AGGREGATE(9,4,A1:A2,m,r))", 3],
    ].forEach(([inline, bound, draws]) => {
      assert.deepEqual(measured(String(inline)), measured(String(bound)), String(inline));
      assert.equal(measured(String(inline))[1], draws, String(inline));
    });
  });

  it("draws for each element in order, and keeps the answer of a helper read in place", () => {
    assert.deepEqual(measured("AGGREGATE(14,4,MAP({1;2},LAMBDA(v,v*10+RAND())),1)"), [20.8, 2]);
    assert.deepEqual(measured("AGGREGATE(9,4,MAP({1;2},LAMBDA(v,RAND())),RAND())"), measured("LET(m,MAP({1;2},LAMBDA(v,RAND())),r,RAND(),AGGREGATE(9,4,m,r))"));
    assert.deepEqual(measured("AGGREGATE(14,4,A1:A3,2)"), [11, 0]);
  });
});

describe("isValueOnlyHelper", () => {
  it("permits MAP and BYROW over array constants with a body drawing and reading only its parameters", () => {
    [
      "MAP({1;2},LAMBDA(v,RAND()))",
      "map({1;2},lambda(v,v+rand()))",
      "BYROW({1;2},LAMBDA(r,RANDBETWEEN(1,9)))",
      "MAP({1;2},{3;4},LAMBDA(a,b,a*b+RAND()))",
      "(MAP({1,2},LAMBDA(v,RAND()*v-1)))",
    ].forEach((text) => assert.equal(isValueOnlyHelper(text), true, text));
  });

  it("refuses every other text", () => {
    [
      "",
      "RAND()",
      "MAP({1;2},LAMBDA(v,v))",
      "MAP(A1:A2,LAMBDA(v,RAND()))",
      "MAP({1;2},LAMBDA(v,A1+RAND()))",
      "MAP({1;2},LAMBDA(v,SUM(v,RAND())))",
      "MAP({1;2},LAMBDA(v,(v+RAND())))",
      "MAP({1;2},LAMBDA(v,-v+RAND()))",
      "MAP({1;2},LAMBDA(v,w,v+RAND()))",
      "MAP({1;2},LAMBDA([v],v+RAND()))",
      "MAP({1;2},RANDBETWEEN)",
      "MAP({1;2},LAMBDA(v,NOW()+v))",
      "MAP({1;2},LAMBDA(rand,rand()))",
      "BYROW({1;2},{3;4},LAMBDA(a,b,a+RAND()))",
      "BYCOL({1;2},LAMBDA(r,RAND()))",
      "MAP({1;2},LAMBDA(v,RAND()))+1",
      "LET(m,MAP({1;2},LAMBDA(v,RAND())),m)",
      "MAP(RANDARRAY(2),LAMBDA(v,v+RAND()))",
    ].forEach((text) => assert.equal(isValueOnlyHelper(text), false, text));
  });
});
