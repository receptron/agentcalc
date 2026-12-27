import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isOneValueFold, withoutOnlyOneValueFolds } from "../../src/engine/oneValueFolds.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

const SCRIPT = [0.3, 0.8, 0.6, 0.2];
const FOLD = "REDUCE(1,{100},RANDBETWEEN)";

/** What `formula` (no `=`) answers below a cell holding 1, the draws answering SCRIPT, and the draws it took. */
const measured = (formula: string): [unknown, number] => {
  const { answer, draws } = withScriptedDraws(SCRIPT, () => valueBelow([[1]], `=${formula}`));
  return [answer, draws];
};

describe("isOneValueFold", () => {
  it("accepts a REDUCE folding RAND or RANDBETWEEN from a literal, written whole", () => {
    [FOLD, " REDUCE(0,A1:A3,RAND) ", 'REDUCE("x",{1;2},RANDBETWEEN)'].forEach((text) => assert.equal(isOneValueFold(text), true, text));
  });

  it("refuses an array or calculated start, another callback, and a fold beside other text", () => {
    [
      "REDUCE({1;2},{100},RANDBETWEEN)",
      "REDUCE(A1,{100},RAND)",
      "REDUCE(1,{100},LAMBDA(a,b,a))",
      "REDUCE(1,{100},RANDARRAY)",
      `${FOLD}+1`,
      "",
      "RAND()",
    ].forEach((text) => assert.equal(isOneValueFold(text), false, text));
  });
});

describe("withoutOnlyOneValueFolds", () => {
  const fold = { kind: "call", text: FOLD };
  it("drops the lift only where every operand is a one-value fold", () => {
    assert.deepEqual(withoutOnlyOneValueFolds([fold]), []);
    assert.deepEqual(withoutOnlyOneValueFolds([fold, fold]), []);
    const constant = { kind: "constant", text: "{1;2}" };
    assert.deepEqual(withoutOnlyOneValueFolds([fold, constant]), [fold, constant]);
    assert.deepEqual(withoutOnlyOneValueFolds([{ kind: "range", text: FOLD }]), [{ kind: "range", text: FOLD }]);
    assert.deepEqual(withoutOnlyOneValueFolds([]), []);
  });
});

describe("a function's argument comparing a one-value fold (#711)", () => {
  it("draws the fold once, as the same fold bound by LET does", () => {
    [
      [`ABS(${FOLD}>50)`, `LET(b,${FOLD},ABS(b>50))`],
      [`IF(${FOLD}>50,1,4)`, `LET(b,${FOLD},IF(b>50,1,4))`],
      [`RAND()+IF(${FOLD}>50,1,4)`, `LET(a,RAND(),b,${FOLD},a+IF(b>50,1,4))`],
      [`IFERROR(${FOLD}>50,0)`, `LET(b,${FOLD},IFERROR(b>50,0))`],
      [`NOT(${FOLD}>50)`, `LET(b,${FOLD},NOT(b>50))`],
      [`ROUND(${FOLD}/7,1)`, `LET(b,${FOLD},ROUND(b/7,1))`],
      [`RAND()+IF(${FOLD}>50,1,4)&"|"&RAND()`, `LET(a,RAND(),b,${FOLD},c,RAND(),a+IF(b>50,1,4)&"|"&c)`],
    ].forEach(([formula = "", bound = ""]) => assert.deepEqual(measured(formula), measured(bound), formula));
  });

  // Main's answers: a fold beside a table, or a callback other than a draw by name, is lifted as before.
  it("lifts as before beside a table and over another callback", () => {
    [
      [`SUM(ABS(${FOLD}+{1;2}))`, 183, 1],
      [`SUM(IF(${FOLD}>{50;60},1,4))`, 2, 1],
      [`SUM(IF(${FOLD}>50,{1;2},4))`, 3, 1],
      ["IF(REDUCE({1;2},{100},RANDBETWEEN)>50,1,4)", 1, 2],
      ["ABS(REDUCE(1,{100},LAMBDA(a,b,RANDBETWEEN(a,b)))>50)", 0, 2],
    ].forEach(([formula = "", answer, draws]) => assert.deepEqual(measured(String(formula)), [answer, draws], String(formula)));
  });
});
