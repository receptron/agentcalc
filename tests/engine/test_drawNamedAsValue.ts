// A drawing function written as a value rather than called (`LET(ABS,RAND,ABS())`, `REDUCE(1,{100},(RANDBETWEEN))`)
// may be called through whatever it reaches, so the text holding it is not read ahead as answering alike (#670).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { evaluatesAlike } from "../../src/engine/answersAlike.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

const isBuiltIn = (name: string): boolean => functionRegistry.isBuiltIn(name);

describe("evaluatesAlike and a drawing function written as a value", () => {
  it("refuses a text naming a draw or a sampler as a value", () => {
    ["LET(ABS,RAND,ABS())", "REDUCE(1,{100},(RANDBETWEEN))", "LET(f, now ,f())", "MAP({1},LAMBDA(x,x),SAMPLE)", "IF(TRUE,RANDARRAY)"].forEach((text) =>
      assert.equal(evaluatesAlike(text, isBuiltIn), false, text),
    );
  });

  it("accepts a draw's name in a literal, a sheet's name or a longer name", () => {
    ['LEN("RAND")', "SUM(RAND!A1)", "LET(RANDOM,1,RANDOM)", "LET(x,1,x+ABS(2))"].forEach((text) => assert.equal(evaluatesAlike(text, isBuiltIn), true, text));
  });
});

// RAND answers the script in turn; the LET form binds each argument in written order, drawing each once.
const SCRIPT = [0.3, 0.8, 0.5];
const scripted = (formula: string): { answer: unknown; draws: number } => withScriptedDraws(SCRIPT, () => valueBelow([[1]], formula));

describe("a lookup over a table holding a draw written as a value", () => {
  it("draws once, in written order, as the LET form does (the issue's rows)", () => {
    [
      ['=COUNTIF(LET(ABS,RAND,IF(ABS()>0.4,{1;2},{2;1})),1)&"|"&RAND()', '=LET(t,LET(ABS,RAND,IF(ABS()>0.4,{1;2},{2;1})),COUNTIF(t,1))&"|"&RAND()', "1|0.8", 2],
      [
        '=MATCH(ABS(1),LET(ABS,RAND,IF(ABS()>0.4,{1;2},{2;1})),0)&"|"&RAND()',
        '=LET(a,ABS(1),t,LET(ABS,RAND,IF(ABS()>0.4,{1;2},{2;1})),MATCH(a,t,0))&"|"&RAND()',
        "2|0.8",
        2,
      ],
      [
        '=MATCH(ABS(1),IF(RAND()>0.4,{1;2},{2;1}),0*SUM(LET(ABS,RAND,ABS())))&"|"&RAND()',
        '=LET(a,ABS(1),t,IF(RAND()>0.4,{1;2},{2;1}),o,0*SUM(LET(ABS,RAND,ABS())),MATCH(a,t,o))&"|"&RAND()',
        "2|0.5",
        3,
      ],
      [
        '=MATCH(ABS(1),IF(RAND()>0.4,{1;2},{2;1}),0*SUM(REDUCE(1,{100},(RANDBETWEEN))))&"|"&RAND()',
        '=LET(a,ABS(1),t,IF(RAND()>0.4,{1;2},{2;1}),o,0*SUM(REDUCE(1,{100},(RANDBETWEEN))),MATCH(a,t,o))&"|"&RAND()',
        "2|0.8",
        3,
      ],
    ].forEach(([formula, letForm, answer, draws]) => {
      assert.deepEqual(scripted(String(formula)), { answer, draws }, String(formula));
      assert.deepEqual(scripted(String(letForm)), { answer, draws }, String(letForm));
    });
  });
});
