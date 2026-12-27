// A LET name bound to a choice whose decider draws, and which may answer a union or a function, is decided once, in
// its binding's turn (#755): its answer and draws are those of the decider bound by a name of its own just before it.
// The generated check rerun with LET_DRAWN_CHOICE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const SCRIPT = [0.3, 0.8, 0.6, 0.1, 0.9];
const measured = (formula: string, script: readonly number[] = SCRIPT): [unknown, number] => {
  const { answer: value, draws } = withScriptedDraws(script, () => answer(`=${formula}`));
  return [value, draws];
};

describe("the issue's formulas", () => {
  it("decide a choice that may answer a union once, in its turn", () => {
    assert.deepEqual(measured("LET(x,IF(RAND()<0.5,1,(A1,B1)),y,RAND()<0.7,SUM(IF(x,A1,0),IF(y,B1,B3)))"), [23, 2]);
    assert.deepEqual(measured("LET(x,IF(RAND()>0.5,1,(A1,B1)),AREAS(x))"), [2, 1]);
    assert.deepEqual(measured("LET(x,IF(RAND()<0.5,(A1,B1),1),AREAS(x))"), [2, 1]);
  });

  it("decide a choice that may answer a function in its turn, before a later binding", () => {
    assert.deepEqual(measured("LET(x,CHOOSE(1+RAND(),1,SUM),y,RAND()<0.7,SUM(IF(x,A1,0),IF(y,B1,B3)))"), [23, 2]);
    assert.deepEqual(measured("LET(fn,CHOOSE(1+RAND(),ABS,A1),y,RAND(),fn(-2)+y)"), [2.8, 2]);
  });

  it("answer as the same choices written inline", () => {
    assert.deepEqual(measured("SUM(IF(IF(RAND()<0.5,1,(A1,B1)),A1,0),IF(RAND()<0.7,B1,B3))"), [23, 2]);
    assert.deepEqual(measured("SUM(IF(CHOOSE(1+RAND(),1,SUM),A1,0),IF(RAND()<0.7,B1,B3))"), [23, 2]);
  });
});

const CHOICES = [
  "IF($<0.5,1,(A1,B1))",
  "IF($<0.5,(A1,B1),A2)",
  "IF($<0.5,A11,(A1,B1))",
  "CHOOSE(1+$,1,SUM)",
  "CHOOSE(1+$,ABS,A1)",
  "IF($<0.5,ABS,A1)",
  "IF($<0.5,(A1,B1),ABS)",
  "IF($<0.5,1,(A1:A3,B1:B2))",
  "CHOOSE(1+$,SUM,ABS)",
];
const DECIDERS = ["RAND()", "RAND()*RAND()", "1-RAND()"];
const CALCULATIONS = [
  "SUM(IF(x,A1,0),IF(y,B1,B3))",
  'IFERROR(AREAS(x),"v")&y',
  "ISREF(x)&y",
  'IFERROR(x(-2),"n")&y',
  'IFERROR(SUM(x),"s")&y',
  "ISBLANK(x)&y",
  "5",
  'IFERROR(ROWS(x),"r")&y',
  'IFERROR(ROWS(x(A1:A3)),"c")&y',
];
const GENERATED_FORMULAS = 120;
// The whole first argument of a choice whose first argument holds no comma, and the choice with `c` in its place.
const deciderNamed = (written: string): [string, string] => {
  const [open, comma] = [written.indexOf("("), written.indexOf(",")];
  return [written.slice(open + 1, comma), `${written.slice(0, open)}(c${written.slice(comma)}`];
};
const baseSeed = Number(process.env["LET_DRAWN_CHOICE_SEED"] ?? Date.now() % 1_000_000);

describe(`a drawn choice bound by LET answers as its decider bound just before it (seed ${baseSeed})`, () => {
  it("over generated choices, deciders, calculations and draws", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_FORMULAS }).forEach(() => {
      const [choice, decider, calculation] = [pick(random, CHOICES), pick(random, DECIDERS), pick(random, CALCULATIONS)];
      const script = Array.from({ length: SCRIPT.length }, () => random());
      const written = choice.replace("$", decider);
      const [wholeDecider, choiceOfC] = deciderNamed(written);
      const formula = `LET(x,${written},y,RAND()<0.7,${calculation})`;
      const bound = `LET(c,${wholeDecider},x,${choiceOfC},y,RAND()<0.7,${calculation})`;
      assert.deepEqual(measured(formula, script), measured(bound, script), `seed ${baseSeed}: ${formula}`);
    });
  });
});

describe("a drawn choice bound by LET outside the permitted shape (#755 review 1)", () => {
  it("reads as before", () => {
    [
      ["LET(x,SWITCH(RAND()<0.5,TRUE,A1,SUM((A1,B1)),1,0),ISREF(x))", false, 1],
      ["LET(x,IF(RAND()<0.5,ABS,A1),5)+ISERROR(#REF!)", 6, 0],
      ["LET(x,IF(RAND()<0.5,A1,SUM((A1,B1))),ISREF(x))&ISERROR(#REF!)", "FALSETRUE", 1],
      ["LET(x,IF(MAP({1},{2},RANDBETWEEN),1,(A1,B1)),x)", 1, 3],
      ["LET(x,IF(RAND()<0.5,SUM(MAP({1},{2},RANDBETWEEN)),(A1,B1)),RAND())", 0.6, 3],
      ["LET(x,IF (RAND()<0.5,1,(A1,B1)),x)", "#NAME?", 2],
      ["LET(x,IF(IF(RAND()<0.5,A11:A11,A2),ABS,A1),y,RAND(),ISREF(x)&y)", "FALSE0.3", 2],
      ["LET(x,IF(RAND()<0.5,ABS,RAND()),5)", 5, 0],
      ["LET(x,IF(RAND(1),ABS,SUM),5)", 5, 0],
      ["LET(x,IF(RAND()+.,ABS,SUM),RAND())", 0.3, 1],
      ["LET(x,IF(RAND()+(),ABS,SUM),RAND())", 0.3, 1],
      ["LET(x,CHOOSE(RANDBETWEEN(1),ABS,SUM),5)", 5, 0],
      ["LET(x,(IF(RAND()<0.5,ABS,(A1,B1))),x(-2))", "#VALUE!", 2],
      ["LET(x,(CHOOSE(1+RAND(),ABS,(A1,B1))),x(-2))", "#CALC!", 2],
      ["LET(x,IF(RAND()<1,SUM(MAP({1},{2},(RANDBETWEEN))),(A1,B1)),RAND())", 0.6, 4],
      ["LET(x,IF(RAND()<1,GROUPBY(A1:A2,B1:B2,LAMBDA(v,RAND())),(A1,B1)),RAND())", 0, 6],
    ].forEach(([formula = "", value, draws]) => assert.deepEqual(measured(String(formula)), [value, draws], String(formula)));
  });

  it("binds a choice of a function written whole as its decider named just before it, its body not run", () => {
    const formula = "LET(fn,IF(RAND()<0.5,ABS,LAMBDA(t,RAND())),y,RAND(),fn(-2)+y)";
    assert.deepEqual(measured(formula), measured("LET(c,RAND()<0.5,fn,IF(c,ABS,LAMBDA(t,RAND())),y,RAND(),fn(-2)+y)"));
  });
});

describe("a drawn choice bound by LET answers with the shape its decider named first gives (#755 review 4)", () => {
  it("does not lift the choice over the answers it did not pick", () => {
    [
      ["LET(x,IF(RAND()<0.5,1,(A1:A3,B1:B2)),SUM(x))", "LET(c,RAND()<0.5,x,IF(c,1,(A1:A3,B1:B2)),SUM(x))"],
      ["LET(x,IF(RAND()/0,1,(A1:A3,B1:B2)),ROWS(x))", "LET(c,RAND()/0,x,IF(c,1,(A1:A3,B1:B2)),ROWS(x))"],
      ["LET(x,CHOOSE(1+RAND(),SUM,ABS),ROWS(x(A1:A3)))", "LET(c,1+RAND(),x,CHOOSE(c,SUM,ABS),ROWS(x(A1:A3)))"],
      ["LET(x,IF(RAND()<1,LAMBDA(t,RAND()),LAMBDA(t,SEQUENCE(3))),ROWS(x(1)))", "LET(c,RAND()<1,x,IF(c,LAMBDA(t,RAND()),LAMBDA(t,SEQUENCE(3))),ROWS(x(1)))"],
    ].forEach(([formula = "", named = ""]) => assert.deepEqual(measured(formula), measured(named), formula));
  });
});
