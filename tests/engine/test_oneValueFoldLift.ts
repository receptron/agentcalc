import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isOneValueFold, withoutOnlyOneValueFolds } from "../../src/engine/oneValueFolds.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

const SCRIPT = [0.3, 0.8, 0.6, 0.2];
const FOLD = "REDUCE(1,{100},RANDBETWEEN)";

/** What `formula` (no `=`) answers below a cell holding 1, on the engine's own stream of draws. */
const answered = (formula: string): unknown => valueBelow([[1]], `=${formula}`);

/** The draws `formula` takes, RAND answering SCRIPT. */
const drawsOf = (formula: string): number => withScriptedDraws(SCRIPT, () => answered(formula)).draws;

describe("isOneValueFold", () => {
  it("accepts a REDUCE folding RANDBETWEEN from a literal, written whole, the name bracketed or not", () => {
    [FOLD, " REDUCE(0,A1:A3,RANDBETWEEN) ", 'REDUCE("x",{1;2},RANDBETWEEN)', "REDUCE(1,{100},(RANDBETWEEN))"].forEach((text) =>
      assert.equal(isOneValueFold(text), true, text),
    );
  });

  it("refuses an array or calculated start, another callback, a fold beside other text, and no fold", () => {
    [
      "REDUCE({1;2},{100},RANDBETWEEN)",
      "REDUCE(A1,{100},RANDBETWEEN)",
      "REDUCE(1,{100},LAMBDA(a,b,a))",
      "REDUCE(1,{100},RANDARRAY)",
      "REDUCE(1,{100},((RANDBETWEEN)))",
      `${FOLD}+1`,
      `${FOLD}+${FOLD}`,
      "0",
      " 0 ",
      "",
      "RAND()",
    ].forEach((text) => assert.equal(isOneValueFold(text), false, text));
  });
});

describe("withoutOnlyOneValueFolds", () => {
  const fold = { kind: "call", text: FOLD };
  const alike = (text: string): boolean => !text.includes("RAND");

  it("drops the lift only where its one operand is the call's only one-value fold and nothing else draws", () => {
    assert.deepEqual(withoutOnlyOneValueFolds(`ABS(${FOLD}>50)`, [fold], alike), []);
    assert.deepEqual(withoutOnlyOneValueFolds(`MAX(${FOLD},${FOLD})`, [fold, fold], alike), [fold, fold]);
    assert.deepEqual(
      withoutOnlyOneValueFolds(`BASE(${FOLD},2,${FOLD}*0)`, [fold], () => true),
      [fold],
    );
    assert.deepEqual(withoutOnlyOneValueFolds(`BASE(${FOLD},2,RAND())`, [fold], alike), [fold]);
    const constant = { kind: "constant", text: "{1;2}" };
    assert.deepEqual(withoutOnlyOneValueFolds(`ABS(${FOLD}+{1;2})`, [fold, constant], alike), [fold, constant]);
    assert.deepEqual(withoutOnlyOneValueFolds(`ABS(${FOLD})`, [{ kind: "range", text: FOLD }], alike), [{ kind: "range", text: FOLD }]);
    assert.deepEqual(withoutOnlyOneValueFolds("ABS(1)", [], alike), []);
  });
});

describe("a function's argument comparing a one-value fold (#711)", () => {
  it("draws the fold once and answers as the same fold bound by LET does", () => {
    [
      [`ABS(${FOLD}>50)`, `LET(b,${FOLD},ABS(b>50))`],
      [`IF(${FOLD}>50,1,4)`, `LET(b,${FOLD},IF(b>50,1,4))`],
      [`RAND()+IF(${FOLD}>50,1,4)`, `LET(a,RAND(),b,${FOLD},a+IF(b>50,1,4))`],
      [`IFERROR(${FOLD}>50,0)`, `LET(b,${FOLD},IFERROR(b>50,0))`],
      [`NOT(${FOLD}>50)`, `LET(b,${FOLD},NOT(b>50))`],
      [`ROUND(${FOLD}/7,1)`, `LET(b,${FOLD},ROUND(b/7,1))`],
      ["ABS(REDUCE(1,{100},(RANDBETWEEN))>50)", "LET(b,REDUCE(1,{100},(RANDBETWEEN)),ABS(b>50))"],
    ].forEach(([formula = "", bound = ""]) => {
      assert.deepEqual(answered(formula), answered(bound), formula);
      assert.equal(drawsOf(formula), drawsOf(bound), formula);
    });
  });

  // Main's answers, which match LET: a handler may read a later drawing argument before the fold, so its lift is kept.
  it("keeps the lift beside another drawing argument", () => {
    [
      [`BASE(${FOLD},2,RAND())`, `LET(b,${FOLD},BASE(b,2,RAND()))`],
      [`VALUETOTEXT(${FOLD},INT(RAND()*2))`, `LET(b,${FOLD},VALUETOTEXT(b,INT(RAND()*2)))`],
    ].forEach(([formula = "", bound = ""]) => assert.deepEqual(answered(formula), answered(bound), formula));
  });

  // Main's answers and draws: a second fold is another drawing argument a handler may read first.
  it("keeps the lift beside a second fold", () => {
    [
      [`BASE(${FOLD},2,${FOLD}*0)`, "1001010", 4],
      [`VALUETOTEXT(${FOLD},${FOLD}*0)`, "74", 4],
      [`MAX(${FOLD},${FOLD})`, 90, 2],
    ].forEach(([formula = "", answer, draws]) => {
      assert.deepEqual(answered(String(formula)), answer, String(formula));
      assert.equal(drawsOf(String(formula)), draws, String(formula));
    });
  });

  // Main's answers: a fold beside a table, or a callback other than a draw by name, is lifted as before.
  it("lifts as before beside a table and over another callback", () => {
    [
      [`SUM(ABS(${FOLD}+{1;2}))`, 1],
      [`SUM(IF(${FOLD}>{50;60},1,4))`, 1],
      [`SUM(IF(${FOLD}>50,{1;2},4))`, 1],
      ["IF(REDUCE({1;2},{100},RANDBETWEEN)>50,1,4)", 2],
    ].forEach(([formula = "", draws]) => assert.equal(drawsOf(String(formula)), draws, String(formula)));
  });

  // A fold standing short of its argument is held where the lift read it, as the LET form holds it (#968).
  it("draws a fold inside a larger argument once, as the LET form", () => {
    const formula = "ABS(REDUCE(1,{100},LAMBDA(a,b,RANDBETWEEN(a,b)))>50)";
    assert.equal(drawsOf(formula), 1);
    const bound = "LET(h,REDUCE(1,{100},LAMBDA(a,b,RANDBETWEEN(a,b))),ABS(h>50))";
    assert.equal(drawsOf(formula), drawsOf(bound));
    assert.deepEqual(answered(formula), answered(bound));
  });
});
