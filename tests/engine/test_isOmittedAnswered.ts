import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { answersFalseAhead, withIsOmittedAnswered } from "../../src/engine/isOmittedAnswered.ts";
import "../../src/engine/functions/index.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const isBuiltIn = (name: string): boolean => functionRegistry.isBuiltIn(name);
const fixed = { isBuiltIn, bindsNames: true };
const answered = (formula: string): string => withIsOmittedAnswered(formula, isBuiltIn);

describe("answersFalseAhead", () => {
  it("is true for one written argument naming nothing a binding may replace", () => {
    ["1", "A1:A3", "(A1,B1)", "OFFSET(A1,RAND(),0)", "IF(TRUE,1,(A1,B1))", '"x"', "#REF!", "Sheet2!A1", " (1) ", "ISOMITTED(1)"].forEach((arg) =>
      assert.equal(answersFalseAhead([arg], fixed), true, arg),
    );
  });

  it("is false for a bare name anywhere, a call that binds or is no built-in, the omitted parameter, or another count", () => {
    [
      ["x"],
      ["-x"],
      ["+(x)"],
      ["OFFSET(x,RAND(),0)"],
      ["f(1)"],
      ["LAMBDA(t,t)(1)"],
      ["LET(t,1,t)"],
      ["LAMBDA.OMITTED()"],
      ["+(lambda.omitted())"],
      [""],
      [" "],
      [],
      ["1", "2"],
      ["1", ""],
    ].forEach((args) => assert.equal(answersFalseAhead(args, fixed), false, JSON.stringify(args)));
  });
});

describe("answersFalseAhead given a built-in by its name", () => {
  it("takes it where the formula binds no name, and not where it binds one", () => {
    assert.equal(answersFalseAhead(["MAKEARRAY(1,1,RANDBETWEEN)"], { isBuiltIn, bindsNames: false }), true);
    assert.equal(answersFalseAhead(["MAKEARRAY(1,1,RANDBETWEEN)"], { isBuiltIn, bindsNames: true }), false);
    assert.equal(answersFalseAhead(["MAKEARRAY(1,1,notAFunction)"], { isBuiltIn, bindsNames: false }), false);
  });
});

describe("withIsOmittedAnswered", () => {
  it("replaces only the argument of each call it decides, keeping the call, its case and what is around it", () => {
    assert.equal(answered("ISOMITTED(OFFSET(A1,RAND(),0))+1"), "ISOMITTED(0)+1");
    assert.equal(answered('isomitted(1)&IsOmitted(A1:A2)&"ISOMITTED(2)"'), 'isomitted(0)&IsOmitted(0)&"ISOMITTED(2)"');
    assert.equal(answered("ISOMITTED(ISOMITTED(1))"), "ISOMITTED(0)");
    assert.equal(answered("SUM(1,ISOMITTED(x),ISOMITTED(2))"), "SUM(1,ISOMITTED(x),ISOMITTED(0))");
    assert.equal(answered("ISOMITTED(x+ISOMITTED(RAND()))"), "ISOMITTED(x+ISOMITTED(0))");
    assert.equal(answered("ISOMITTED(OFFSET(A1,MAKEARRAY(1,1,RANDBETWEEN),0))"), "ISOMITTED(0)");
    assert.equal(answered("LET(x,1,ISOMITTED(OFFSET(A1,RAND(),0)))"), "LET(x,1,ISOMITTED(0))");
  });

  it("leaves a name, a binding, the omitted parameter, a refused count and a non-call alone", () => {
    [
      "ISOMITTED(x)",
      "ISOMITTED(-x)",
      "ISOMITTED(LAMBDA.OMITTED())",
      "ISOMITTED()",
      "ISOMITTED(1,2)",
      "ISOMITTED(1,)",
      "ISOMITTED( )",
      "ISOMITTED (1)",
      "税ISOMITTED(1)",
      "$ISOMITTED(1)",
      "X.ISOMITTED(1)",
      "1ISOMITTED(1)",
      "IſOMITTED(1)",
      '"ISOMITTED(1)"',
      "ISOMITTED(1",
      "LET(ISOMITTED,LAMBDA(t,t),ISOMITTED(5))",
      "MAP({1},LAMBDA(ISOMITTED,ISOMITTED(1)))",
      "LET(f,RAND,ISOMITTED(MAKEARRAY(1,1,RANDBETWEEN)))",
      "SUM(1)",
    ].forEach((formula) => assert.equal(answered(formula), formula, formula));
  });
});

// Each piece with what the rewrite writes for it: decided calls lose their argument, everything else is kept.
const PIECES: readonly (readonly [string, string])[] = [
  ["ISOMITTED(OFFSET(A1,RAND(),0))", "ISOMITTED(0)"],
  ["isomitted(A1:A3)", "isomitted(0)"],
  ["ISOMITTED(ISOMITTED(1))", "ISOMITTED(0)"],
  ["ISOMITTED(x)", "ISOMITTED(x)"],
  ["ISOMITTED(1,2)", "ISOMITTED(1,2)"],
  ["$ISOMITTED(1)", "$ISOMITTED(1)"],
  ["税ISOMITTED(1)", "税ISOMITTED(1)"],
  ['"ISOMITTED(1)"', '"ISOMITTED(1)"'],
  ["A1", "A1"],
  ["RAND()", "RAND()"],
  ["SUM(1,2)", "SUM(1,2)"],
  ["x", "x"],
];
const JOINS = ["+", "&", ",", "*"];
const TRIALS = 400;
const LONGEST = 6;
const seed = Number(process.env["ISOMITTED_SEED"] ?? Date.now() % 1_000_000);

/** A formula of joined pieces in a SUM, and what the rewrite must make of it. */
function generated(random: Random): [string, string] {
  const chosen = Array.from({ length: 1 + Math.floor(random() * LONGEST) }, () => pick(random, PIECES));
  const joins = chosen.map(() => pick(random, JOINS));
  const join = (side: 0 | 1): string => `SUM(${chosen.map((piece, at) => `${at === 0 ? "" : joins[at]}${piece[side]}`).join("")})`;
  return [join(0), join(1)];
}

describe(`withIsOmittedAnswered over generated formulas (seed ${seed})`, () => {
  it("writes exactly the decided calls' arguments as 0 and keeps every other character", () => {
    const random = seededRandom(seed);
    Array.from({ length: TRIALS }, () => generated(random)).forEach(([formula, expected]) =>
      assert.equal(answered(formula), expected, `seed ${seed}: ${formula}`),
    );
  });
});
