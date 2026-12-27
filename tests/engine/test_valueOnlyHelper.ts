// A MAP or BYROW over array constants whose LAMBDA draws and reads only its parameters answers a table of values, so
// AGGREGATE calculates it once, as LET binding it does; each invocation keeps its own draw, in order.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { isValueOnlyHelper } from "../../src/engine/valueOnlyHelper.ts";
import { drawnPlan } from "../../src/engine/aggregateDrawnValues.ts";
import { MAX_BRACKET_DEPTH } from "../../src/engine/drawingFallback.ts";
import "../../src/engine/index.ts";

/** RAND's answers in turn. */
const SCRIPT = [0.3, 0.8, 0.6, 0.1, 0.9];

/** What `formula` (no `=`) answers with RAND scripted, and the draws it takes. */
const measured = (formula: string): [unknown, number] => {
  const run = withScriptedDraws(SCRIPT, () => answer(`=${formula}`));
  return [run.answer, run.draws];
};

// The most parameters a LAMBDA takes (lambdaParameters.ts); MAP's inputs and LAMBDA together stay within its arguments.
const MOST_PARAMETERS = 253;

/** A MAP over `count` one-element constants with a LAMBDA of as many parameters, drawing once. */
const wideMap = (count: number): string => {
  const params = Array.from({ length: count }, (_, at) => `arg_${at}`);
  return `MAP(${"{1},".repeat(count)}LAMBDA(${params.join(",")},RAND()))`;
};

// The drawn sums are pinned to their decimal spelling, which floating addition meets only within rounding.
const SUM_TOLERANCE = 1e-9;

/** A drawing MAP the reference form of AGGREGATE reads as LET binding it. */
const DRAWING = "MAP({1;2},LAMBDA(v,v*10+RAND()))";

describe("AGGREGATE over a value-only MAP or BYROW", () => {
  it("calculates the helper once, as LET binding it", () => {
    [
      ["AGGREGATE(9,4,A1:A2,MAP({1;2},LAMBDA(v,RAND())))", "LET(m,MAP({1;2},LAMBDA(v,RAND())),AGGREGATE(9,4,A1:A2,m))", 2],
      ["AGGREGATE(9,4,A1:A2,BYROW({1;2},LAMBDA(r,RAND())))", "LET(m,BYROW({1;2},LAMBDA(r,RAND())),AGGREGATE(9,4,A1:A2,m))", 2],
      ["AGGREGATE(9,6,A1:A2,MAP({1;2},LAMBDA(v,v+RAND())))", "LET(m,MAP({1;2},LAMBDA(v,v+RAND())),AGGREGATE(9,6,A1:A2,m))", 2],
      ["AGGREGATE(9,4,A1:A2,MAP({1;2},{3;4},LAMBDA(a,b,a*b+RAND())))", "LET(m,MAP({1;2},{3;4},LAMBDA(a,b,a*b+RAND())),AGGREGATE(9,4,A1:A2,m))", 2],
      ["AGGREGATE(9,4,A1:A2,MAP({1;2},LAMBDA(v,RAND())),RAND()*100)", "LET(m,MAP({1;2},LAMBDA(v,RAND())),r,RAND()*100,AGGREGATE(9,4,A1:A2,m,r))", 3],
      ["AGGREGATE(9,4,A1:A2,MAP({1;2},LAMBDA(ß,SS+RAND())))", "LET(m,MAP({1;2},LAMBDA(ß,SS+RAND())),AGGREGATE(9,4,A1:A2,m))", 2],
    ].forEach(([inline, bound, draws]) => {
      assert.deepEqual(measured(String(inline)), measured(String(bound)), String(inline));
      assert.equal(measured(String(inline))[1], draws, String(inline));
    });
  });

  it("draws for each element in order, and keeps the answer of a helper read in place", () => {
    assert.deepEqual(measured("AGGREGATE(14,4,MAP({1;2},LAMBDA(v,v*10+RAND())),1)"), [20.8, 2]);
    assert.deepEqual(
      measured("AGGREGATE(9,4,MAP({1;2},LAMBDA(v,RAND())),RAND()*100)"),
      measured("LET(m,MAP({1;2},LAMBDA(v,RAND())),r,RAND()*100,AGGREGATE(9,4,m,r))"),
    );
    assert.deepEqual(measured("AGGREGATE(14,4,A1:A3,2)"), [11, 0]);
    assert.deepEqual(measured(`AGGREGATE(4,4,A1:A2,${DRAWING})`), [20.8, 2]);
  });

  it("draws a decision held for the formula first, as an outer LET binding it", () => {
    [
      [
        "AGGREGATE(9,4,A1:A2,MAP({1;2},LAMBDA(v,RAND())),IF(RAND()<0.5,A1,B1))",
        "LET(d,RAND()<0.5,m,MAP({1;2},LAMBDA(v,RAND())),AGGREGATE(9,4,A1:A2,m,IF(d,A1,B1)))",
      ],
      [
        "AGGREGATE(9,4,A1:A2,MAP({1;2},LAMBDA(v,RAND())),CHOOSE(1+RAND(),A1,B1))",
        "LET(d,1+RAND(),m,MAP({1;2},LAMBDA(v,RAND())),AGGREGATE(9,4,A1:A2,m,CHOOSE(d,A1,B1)))",
      ],
    ].forEach(([inline = "", bound = ""]) => {
      assert.deepEqual(measured(inline), measured(bound), inline);
      assert.equal(measured(inline)[1], 3, inline);
    });
  });

  // Each answer and draw count is origin/main's: the array form (14 to 19), and a call whose other arguments are not all
  // values written or draws of numbers alone, are left.
  it("leaves the array form, a call with another kind of argument and other inputs as on main", () => {
    [
      ["AGGREGATE(9,4,A1:A2,MAP({1;2}+{3,4},LAMBDA(v,RAND())))", 12.9, 8],
      ["AGGREGATE(9,4,A1:A2,MAP({1;2,A1},LAMBDA(v,RAND())))", 12.7, 4],
      ["AGGREGATE(9,4,A1:A2,MAP({1;2},LAMBDA(税,税税+RAND())))", "#NAME?", 4],
      [`AGGREGATE(16,4,${DRAWING},RAND())`, 13.74, 3],
      [`AGGREGATE(14,4,${DRAWING},{1;2})`, 20.8, 4],
      [`AGGREGATE(9,4,MAP({1;2},LAMBDA(v,v)),${DRAWING})`, 33.7, 4],
      ["AGGREGATE(9,4,A1:A2,MAP({1;2},LAMBDA(v,RAND())),LET(x,1,x))", 13.7, 4],
      ["AGGREGATE(9,4,A1:A2,MAP({1;2},LAMBDA(v,RAND())),SUM(A1:A2)+RAND())", 25.6, 5],
      ["AGGREGATE(9,4,A1:A2,MAP({1;2},LAMBDA(v,RAND())),MAP({1;2},LAMBDA(v,RAND())))", 13.6, 6],
      ["AGGREGATE(9,6,A1:A2,MAP({1;2},LAMBDA(v,2v+RAND())),RAND())", 12.9, 5],
      ["AGGREGATE(9,6,A1:A2,MAP({1;2},LAMBDA(v,RAND())),IF(RAND()<0.5,LAMBDA(x,x),1))", "#CALC!", 6],
      ["AGGREGATE(9,6,A1:A2,MAP({1;2},LAMBDA(v,RAND())),CHOOSE(1+RAND(),5,LAMBDA(2)))", 17.7, 6],
    ].forEach(([formula, expected, draws]) => {
      const [value, taken] = measured(String(formula));
      assert.equal(taken, draws, String(formula));
      assert.ok(typeof value === "number" && typeof expected === "number" ? Math.abs(value - expected) < SUM_TOLERANCE : value === expected, String(formula));
    });
  });
});

// Each answer and draw count is origin/main's: the helper is admitted only as the call's sole callback.
describe("AGGREGATE with a callback among its leading arguments", () => {
  it("reads the call as on main", () => {
    [
      ["AGGREGATE(9,MAP({4},LAMBDA(v,v+RAND())),A1:A2,MAP({1;2},LAMBDA(v,RAND())))", 13, 5],
      ["AGGREGATE(MAP({9},LAMBDA(v,v+RAND())),4,A1:A2,MAP({1;2},LAMBDA(v,RAND())))", 13, 5],
      ["AGGREGATE(9,MAP({4},LAMBDA(v,v)),A1:A2,MAP({1;2},LAMBDA(v,RAND())))", 12.7, 4],
    ].forEach(([formula, value, draws]) => {
      assert.deepEqual(measured(String(formula)), [value, draws], String(formula));
    });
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
      "MAP({1;2},LAMBDA(ß,SS+RAND()))",
      wideMap(MOST_PARAMETERS),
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
      "MAP({1;2}+{3,4},LAMBDA(v,RAND()))",
      "MAP({1;2,A1},LAMBDA(v,RAND()))",
      "MAP({1;2},LAMBDA(税,税税+RAND()))",
      "MAP({1;2},LAMBDA(v,2v+RAND()))",
      "MAP({1;2},LAMBDA(v,2.v+RAND()))",
      "MAP({1;2},LAMBDA(v,v2+RAND()))",
      wideMap(MOST_PARAMETERS + 1),
    ].forEach((text) => assert.equal(isValueOnlyHelper(text), false, text));
  });

  it("admits a helper only within the bracket depth the drawn plan reads", () => {
    const wrapped = (depth: number): string => `${"(".repeat(depth)}MAP({1;2},LAMBDA(v,RAND()))${")".repeat(depth)}`;
    assert.equal(drawnPlan(["9", "4", wrapped(1)], 2).length, 1);
    assert.deepEqual(drawnPlan(["9", "4", wrapped(MAX_BRACKET_DEPTH)], 2), []);
  });
});
