import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { bracketSpans, withIsOmittedAnswered } from "../../src/engine/isOmittedAnswered.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

describe("bracketSpans", () => {
  it("pairs each round bracket with its close and counts its own commas only", () => {
    const spans = bracketSpans("F(1,G(2),{3,4})+H((5))");
    assert.deepEqual(spans.get(1), { close: 14, isOneArgument: false });
    assert.deepEqual(spans.get(5), { close: 7, isOneArgument: true });
    assert.deepEqual(spans.get(17), { close: 21, isOneArgument: true });
    assert.equal(spans.has(9), false);
  });

  it("leaves an unclosed bracket out, and counts code units past a surrogate pair", () => {
    assert.equal(bracketSpans("F(1").has(1), false);
    assert.deepEqual(bracketSpans("𠮷F(1)").get(3), { close: 5, isOneArgument: true });
  });
});

describe("withIsOmittedAnswered", () => {
  it("replaces only the argument of each call given one, keeping the call, its case and what is around it", () => {
    assert.equal(withIsOmittedAnswered("ISOMITTED(OFFSET(A1,RAND(),0))+1"), "ISOMITTED(0)+1");
    assert.equal(withIsOmittedAnswered('isomitted(x)&IsOmitted(A1:A2)&"ISOMITTED(2)"'), 'isomitted(0)&IsOmitted(0)&"ISOMITTED(2)"');
    assert.equal(withIsOmittedAnswered("ISOMITTED(ISOMITTED(1))"), "ISOMITTED(0)");
    assert.equal(withIsOmittedAnswered("ISOMITTED({1,2})+ISOMITTED(R1C1)"), "ISOMITTED(0)+ISOMITTED(0)");
    assert.equal(withIsOmittedAnswered('ISOMITTED(1&"LAMBDA.OMITTED(")'), "ISOMITTED(0)");
    assert.equal(withIsOmittedAnswered("ISERROR(ISOMITTEDx)&ISOMITTED(1)"), "ISERROR(ISOMITTEDx)&ISOMITTED(0)");
  });

  it("leaves a formula that binds names, a refused count and a non-call alone", () => {
    [
      "LET(x,1,ISOMITTED(1))",
      "lambda(x,ISOMITTED(1))",
      "LAMBDA (x,ISOMITTED(1))",
      "LET\t(x,1,ISOMITTED(1))",
      "LAMBDA.APPLY (f,ISOMITTED(1))",
      "ISOMITTED(LAMBDA.OMITTED())",
      "ISOMITTED(LAMBDA.APPLY(f,1))",
      "ISOMITTED(1)+LET.VALUE(1)",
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
      "SUM(1)",
    ].forEach((formula) => assert.equal(withIsOmittedAnswered(formula), formula, formula));
  });

  it("does not take a text holding LET( or LAMBDA( for a binding", () => {
    assert.equal(withIsOmittedAnswered('ISOMITTED(1)&"LET(x"&OUTLET(1)'), 'ISOMITTED(0)&"LET(x"&OUTLET(1)');
  });
});

// Each piece with what the rewrite writes for it: calls given one argument lose it, everything else is kept.
const PIECES: readonly (readonly [string, string])[] = [
  ["ISOMITTED(OFFSET(A1,RAND(),0))", "ISOMITTED(0)"],
  ["isomitted(A1:A3)", "isomitted(0)"],
  ["ISOMITTED(ISOMITTED(1))", "ISOMITTED(0)"],
  ["ISOMITTED(x)", "ISOMITTED(0)"],
  ["ISOMITTED({1,2})", "ISOMITTED(0)"],
  ["ISOMITTED(1,2)", "ISOMITTED(1,2)"],
  ["ISOMITTED(SUM(1,2),)", "ISOMITTED(SUM(1,2),)"],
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
  it("writes exactly the one-argument calls' arguments as 0 and keeps every other character", () => {
    const random = seededRandom(seed);
    Array.from({ length: TRIALS }, () => generated(random)).forEach(([formula, expected]) =>
      assert.equal(withIsOmittedAnswered(formula), expected, `seed ${seed}: ${formula}`),
    );
  });

  it("leaves the same formulas alone inside a LET", () => {
    const random = seededRandom(seed);
    Array.from({ length: TRIALS }, () => `LET(y,1,${generated(random)[0]})`).forEach((formula) =>
      assert.equal(withIsOmittedAnswered(formula), formula, `seed ${seed}: ${formula}`),
    );
  });
});
