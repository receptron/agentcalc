// A LET binding whose value writes a union it cannot answer evaluates that value once: the union is looked for only
// where an IF, IFS, CHOOSE, SWITCH or LET chain can answer one as written (unionReach.ts).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { unionAnsweredBy, type Evaluate } from "../../src/engine/unionCalls.ts";
import { mayAnswerUnion } from "../../src/engine/unionReach.ts";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

const SCRIPT = [0.3, 0.8, 0.1];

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

const LEAVES = ["(A1,B1)", "((A1,B1))", "A1", "1", "SUM((A1,B1))", "(A1,B1) A1", "u", "f(1)", "INDEX((A1,B1),1,1,1)"];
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
    ["SUM((A1,B1))", "SUM((A1,B1))*2", "IFERROR((A1,B1),A2)", "LET(v,RAND(),SUM((A1,B1))*v)", "IF(RAND()<0.5,SUM((A1,B1)),0)", "A1", ""].forEach((text) =>
      assert.equal(mayAnswerUnion(text), false, text),
    );
    assert.ok(generated.some((text) => !mayAnswerUnion(text) && text.includes("(A1,B1)")));
  });

  it("is true for a union any branch of a chain answers, through names and LAMBDAs", () => {
    ["(A1,B1)", "IF(c,(A1,B1),A2)", "CHOOSE(k,A2,IF(c,A3,(A1,B1)))", "LET(u,(A1,B1),IF(c,u,A2))", "LET(f,LAMBDA(q,(A1,B1)),f(1))"].forEach((text) =>
      assert.equal(mayAnswerUnion(text), true, text),
    );
  });
});
