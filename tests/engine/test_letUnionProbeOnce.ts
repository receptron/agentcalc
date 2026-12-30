// A LET binding whose value writes a union it cannot answer evaluates that value once: the union is looked for only
// where an IF, IFS, CHOOSE, SWITCH or LET chain can answer one as written (unionReach.ts).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { unionAnsweredBy, type Evaluate } from "../../src/engine/unionCalls.ts";
import { mayAnswerUnion as answersUnionWith } from "../../src/engine/unionReach.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

const SCRIPT = [0.3, 0.8, 0.1];
const CAPTURING = ["LET(f,LAMBDA(q,q),LET(LAMBDA,LAMBDA(q,r,(A1,B1)),f))"];
// A name matched as FALSE (`falſe`) would capture the FALSE written in for `v`; it is refused, so no union is answered.
const MATCHED_AS_LOGICAL = ["LET(fal\u017fe,(A1,B1),v,1=2,v)", "LET(v,1=2,LET(fal\u017fe,(A1,B1),v))"];

describe("a LET binding writing a union it does not answer", () => {
  it("draws its value once, as the value written in place does", () => {
    const cases: readonly (readonly [string, unknown, number])[] = [
      ["LET(t,LET(v,RAND()<0.5,SUM((A1,B1))*v),t)", 3, 1],
      ["LET(t,IF(RAND()<0.5,SUM((A1,B1)),0),t)", 3, 1],
      ["LET(t,LET(v,RAND()<0.5,SUM((A1,B1))*v),ROW(IF(t,A11,A1)))", 11, 1],
      ["ROW(IF(LET(v,RAND()<0.5,SUM((A1,B1))*v),A11,A1))", 11, 1],
      // A union the value can answer is still bound as that union, its condition drawn once.
      ["LET(x,IF(RAND()<0.5,(A1,B1),A2),AREAS(x))", 2, 1],
      ["LET(u,(A1,B1),x,IF(RAND()<0.5,u,A2),AREAS(x))", 2, 1],
      ["LET(x,LET(u,(A1,B1),IF(RAND()<0.5,u,A2)),AREAS(x))", 2, 1],
      // A union of a chosen union and another area, and a union only in a deciding argument.
      ["LET(x,LET(u,IF(TRUE,(A1,B1),A2),(u,C1)),AREAS(x))", 3, 0],
      ["LET(x,LET(u,IF(TRUE,(A1,B1),A2),(u,C1)),SUM(x))", 6, 0],
      ["LET(t,LET(v,RAND(),IF(IF(TRUE,TRUE,(A1,B1)),v,0)),t)", 0.3, 1],
      // A LET given whole to a function reading unions still answers the union it binds.
      ["AREAS(LET(u,IF(RAND()<0.5,(A1,B1),A2),u))", 2, 1],
      // An operator spaced or beside a range, and a deciding union beside a single cell or an empty argument.
      ["LET(x,LET(v,RAND()<0.5,SUM((A1,B1)) * v),x)", 3, 1],
      ["LET(x,LET(v,RAND(),SUM((A1,B1))*A1:A1*v),x)", 0.8999999999999999, 1],
      ["LET(x,LET(v,RAND(),IF(SUM((A1,B1)),v,A2)),x)", 0.3, 1],
      ["LET(x,LET(v,RAND(),IF(SUM((A1,B1)),v,)),x)", 0.3, 1],
      ['LET(x,LET(v,RAND(),IF(SUM((A1,B1)),v,"a""b")),x)', 0.3, 1],
      // Spaces inside a bracket cost nothing.
      ...[1, 1001].map((spaces): readonly [string, unknown, number] => [`LET(x,LET(v,RAND(),IF(SUM((A1,B1)),v,(${" ".repeat(spaces)}0))),x)`, 0.3, 1]),
      // A name a value written in for another name could be captured by keeps the probe.
      ...CAPTURING.flatMap((value): (readonly [string, unknown, number])[] => [
        [`LET(x,${value},AREAS(x))`, 2, 0],
        [`LET(x,${value},SUM(x))`, 3, 0],
      ]),
      ...MATCHED_AS_LOGICAL.flatMap((value): (readonly [string, unknown, number])[] => [
        [`LET(x,${value},AREAS(x))`, "#NAME?", 0],
        [`LET(x,${value},SUM(x))`, "#NAME?", 0],
      ]),
      // A LAMBDA called inside a function's arguments or an operator answers no union of the whole.
      ["LET(x,LET(f,LAMBDA(q,q),v,RAND(),SUM((A1,B1),f(v))),SUM(x))", 3.3, 1],
      ["LET(x,LET(f,LAMBDA(q,q),v,RAND(),SUM((A1,B1))*f(v)),SUM(x))", 0.8999999999999999, 1],
      // A LET name shadowing a chooser is called as the LAMBDA it binds.
      ...["IF", "IFS", "CHOOSE", "SWITCH", "LET", "IFERROR", "IFNA"].flatMap((name): (readonly [string, unknown, number])[] => [
        [`SUM(LET(${name},LAMBDA(q,r,s,(A1,B1)),${name}(1,2,3)))`, 3, 0],
        [`LET(x,LET(${name},LAMBDA(q,r,s,(A1,B1)),${name}(1,2,3)),AREAS(x))`, 2, 0],
      ]),
    ];
    cases.forEach(([formula, expected, draws]) =>
      assert.deepEqual(
        withScriptedDraws(SCRIPT, () => answer(`=${formula}`)),
        { answer: expected, draws },
        formula,
      ),
    );
  });
});

const LEAVES = ["(u,C1)", "(f(1),C1)", "(A1,B1)", "((A1,B1))", "A1", "1", "SUM((A1,B1))", "(A1,B1) A1", "u", "f(1)", "INDEX((A1,B1),1,1,1)"];
const WRAPPERS = [
  "IF(TRUE,%,A2)",
  "IF(FALSE,A2,%)",
  "IF(FALSE,%)",
  "IFS(FALSE,A2,TRUE,%)",
  "CHOOSE(2,A2,%)",
  "CHOOSE(1,%,A2)",
  "SWITCH(2,1,A2,%)",
  "SWITCH(1,1,%,A2)",
  "IFERROR(%,A2)",
  "IFNA(A2,%)",
  "LET(u,%,u)",
  "LET(u,(A1,B1),%)",
  "LET(u,A2,%)",
  "LET(f,LAMBDA(q,%),f(1))",
  "LET(f,LAMBDA(q,(A1,B1)),%)",
  "(%)",
  "SUM(%)",
  "%*1",
  "LET(u,IF(TRUE,(A1,B1),A2),%)",
  "LET(f,LAMBDA(q,IF(TRUE,(A1,B1),A2)),%)",
  "LET(ABS,LAMBDA(q,(A1,B1)),ABS(%))",
  "IF(IF(TRUE,TRUE,%),1,2)",
  ...["IF", "IFS", "CHOOSE", "SWITCH", "LET", "IFERROR", "IFNA"].map((name) => `LET(${name},LAMBDA(q,r,s,%),${name}(1,2,3))`),
];

/** Every leaf inside up to `depth` wrappers. */
const texts = (depth: number): string[] =>
  depth === 0 ? LEAVES : [...texts(depth - 1), ...texts(depth - 1).flatMap((inner) => WRAPPERS.map((wrapper) => wrapper.replace("%", inner)))];

/** Conditions, indexes and case values as their literals; anything else (a reference, a call) evaluates to nothing. */
const literal: Evaluate = (text) => {
  const written = text.trim().toUpperCase();
  if (written === "TRUE" || written === "FALSE") return written === "TRUE";
  return /^\d+$/.test(written) ? Number(written) : null;
};

const mayAnswerUnion = (text: string): boolean => answersUnionWith(text, (name) => functionRegistry.isBuiltIn(name));

describe("mayAnswerUnion", () => {
  const generated = texts(2);

  it("holds wherever unionAnsweredBy finds a union", () => {
    const found = generated.filter((text) => unionAnsweredBy(text, literal) !== null);
    assert.ok(found.length > 0, "the generator reaches unions answered");
    assert.deepEqual(
      found.filter((text) => !mayAnswerUnion(text)),
      [],
    );
  });

  it("is false for a union written only inside another call, an operator or a catcher", () => {
    [
      "SUM((A1,B1))",
      "SUM((A1,B1))*2",
      "IFERROR((A1,B1),A2)",
      "LET(v,RAND(),SUM((A1,B1))*v)",
      "IF(RAND()<0.5,SUM((A1,B1)),0)",
      "IF(IF(TRUE,TRUE,(A1,B1)),1,0)",
      "LET(f,LAMBDA(q,q),v,RAND(),SUM((A1,B1),f(v)))",
      "LET(f,LAMBDA(q,q),v,RAND(),SUM((A1,B1))*f(v))",
      "LET(v,RAND(),IF(IF(TRUE,TRUE,(A1,B1)),v,0))",
      '"(A1,B1)"',
      "LET(v,1,LET(v,v,v))",
      "1",
      "A1",
      "",
      "SUM((A1,B1)) * v",
      "SUM((A1,B1))*A1:A1*v",
      "LET(v,RAND(),IF(SUM((A1,B1)),v,A2))",
    ].forEach((text) => assert.equal(mayAnswerUnion(text), false, text));
    assert.ok(generated.some((text) => !mayAnswerUnion(text) && text.includes("(A1,B1)")));
  });

  it("is true for a union any branch of a chain answers, through names and LAMBDAs", () => {
    [
      "(A1,B1)",
      "IF(c,(A1,B1),A2)",
      "CHOOSE(k,A2,IF(c,A3,(A1,B1)))",
      "LET(u,(A1,B1),IF(c,u,A2))",
      "LET(f,LAMBDA(q,(A1,B1)),f(1))",
      "LET(u,IF(TRUE,(A1,B1),A2),(u,C1))",
      "LET(ABS,LAMBDA(q,(A1,B1)),ABS(1))",
      "SWITCH(1,1,A2,(A1,B1))",
      "LET(IF,LAMBDA(q,r,s,(A1,B1)),IF(1,2,3))",
      "LET(fal\u017fe,(A1,B1),FALSE)",
      ...CAPTURING,
      ...MATCHED_AS_LOGICAL,
      "LET(f,LAMBDA(q,(A1,B1)),(f(1),C1))",
      "x",
    ].forEach((text) => assert.equal(mayAnswerUnion(text), true, text));
  });
});

describe("a LET whose names each double the one before", () => {
  it("is read without writing them in", () => {
    const steps = 60;
    const chain = Array.from({ length: steps }, () => "v,v+v").join(",");
    const value = `LET(v,RAND(),${chain},SUM((A1,B1))*v)`;
    assert.equal(mayAnswerUnion(value), false);
    assert.deepEqual(withScriptedDraws(SCRIPT, () => answer(`=LET(t,${value},t)`)).draws, 1);
  });

  it("asks each name once, however often it is read", () => {
    assert.equal(mayAnswerUnion(`LET(v,1,${"v,IF(TRUE,v,v),".repeat(60)}v)`), false);
  });
});

describe("a LET of many names, a deeply nested union or many brackets, in a branch not chosen", () => {
  const nested = `${"(".repeat(4000)}A1${",A1)".repeat(4000)}`;
  const wrapped = `${"(".repeat(8000)}1${")".repeat(8000)}`;
  const ranged = `'x'+${"A1:(".repeat(3000)}A1${")".repeat(3000)}+Sheet2!A1:B1`;
  const formulas = [`LET(v,1,${"v,1,".repeat(20000)}2)`, `LET(v,1,${"v,v,".repeat(12000)}v)`, nested, wrapped, ranged].map(
    (wide) => `LET(t,IF(TRUE,SUM((A1,B1)),${wide}),t)`,
  );

  it("is read without recursing along its names, and gives up on a long chain of them", () => {
    assert.deepEqual(
      formulas.map((formula) => mayAnswerUnion(formula.slice("LET(t,".length, -",t)".length))),
      [false, true, true, true, false],
    );
  });

  it("leaves the cell's answer as it was", () => {
    // The deep range expression is left out: the evaluator's own range parser fails on it on main too.
    formulas.slice(0, -1).forEach((formula) => assert.equal(answer(`=${formula}`), 3));
  });
});
