// A LAMBDA argument written empty leaves its parameter out, and ISOMITTED tells it apart (#412).
// The generated check: for any choice of arguments left out, ISOMITTED marks exactly those, and a sum
// over the parameters is the sum of the ones given. Rerun with ISOMITTED_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";
import { inlineLambdaCalls } from "../../src/engine/nameBinding.ts";
import { OMITTED_ARGUMENT } from "../../src/engine/boundNames.ts";

describe("ISOMITTED", () => {
  it("is TRUE for a parameter whose argument is written empty, inline or through a name", () => {
    assert.equal(formulaValue("=LAMBDA(a,b,ISOMITTED(b))(1,)"), true);
    assert.equal(formulaValue("=LAMBDA(a,b,ISOMITTED(b))(1, )"), true);
    assert.equal(formulaValue("=LET(f,LAMBDA(a,b,IF(ISOMITTED(b),a,a+b)),f(1,))"), 1);
    assert.equal(formulaValue("=LET(f,LAMBDA(a,b,IF(ISOMITTED(b),a,a+b)),f(1,2))"), 3);
  });

  it("carries a left-out parameter through to a LAMBDA it is given to", () => {
    assert.equal(formulaValue("=LET(g,LAMBDA(y,ISOMITTED(y)),f,LAMBDA(a,b,g(b)),f(1,))"), true);
  });

  it("is FALSE for anything else", () => {
    assert.equal(formulaValue("=LAMBDA(a,b,ISOMITTED(b))(1,2)"), false);
    assert.equal(formulaValue('=LAMBDA(a,b,ISOMITTED(b))(1,"")'), false);
    assert.equal(formulaValue("=LAMBDA(a,b,ISOMITTED(b+1))(1,)"), false);
    assert.equal(formulaValue("=ISOMITTED(1)"), false);
    assert.equal(formulaValue("=ISOMITTED(A1)"), false);
    assert.equal(formulaValue("=LAMBDA(a,ISOMITTED(a))(LAMBDA.OMITTED)"), false);
  });

  it("cannot be undone by binding the engine's own names", () => {
    assert.equal(formulaValue("=LAMBDA(a,LET(LAMBDA.OMITTED,LAMBDA(x,9),ISOMITTED(a)))()"), "#NAME?");
    assert.equal(formulaValue("=LET(LET.VALUE,1,2)"), "#NAME?");
  });
});

describe("a left-out parameter", () => {
  it("reads as 0, as an empty argument does", () => {
    assert.equal(formulaValue("=LAMBDA(a,b,a+b)(1,)"), 1);
    assert.equal(formulaValue("=LAMBDA(a,b,b)(1,)"), 0);
  });

  it("is only an argument written empty: fewer arguments than parameters are still #VALUE!", () => {
    assert.equal(formulaValue("=LAMBDA(a,b,a+b)(1)"), "#VALUE!");
    assert.equal(formulaValue("=LAMBDA(a,b,a+b)(1,2,3)"), "#VALUE!");
  });

  it("is written as the engine's own call; empty brackets are one argument left out, or none for no parameters", () => {
    assert.equal(formulaValue("=LAMBDA(a,ISOMITTED(a))()"), true);
    assert.equal(inlineLambdaCalls("LAMBDA(a,b,b)(1,)"), `((${OMITTED_ARGUMENT}))`);
    assert.equal(inlineLambdaCalls("LAMBDA(7)()"), "(7)");
    assert.equal(formulaValue("=LAMBDA(7)()"), 7);
  });
});

const baseSeed = Number(process.env["ISOMITTED_SEED"] ?? Date.now() % 1_000_000);
const NAMES = ["p", "q", "s", "t"];

describe(`left-out arguments, generated (seed ${baseSeed})`, () => {
  it("ISOMITTED marks exactly the empty ones, and the rest add up", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 60 }).forEach(() => {
      const params = NAMES.slice(0, 1 + Math.floor(random() * NAMES.length));
      const given = params.map(() => (random() < 0.5 ? null : Math.floor(random() * 100)));
      const written = given.map((value) => (value === null ? "" : String(value))).join(",");
      const marks = params.map((name, index) => `ISOMITTED(${name})*${2 ** index}`).join("+");
      const sum = params.join("+");
      const call = (body: string): string => `=LAMBDA(${params.join(",")},${body})(${written})`;
      const label = `seed ${baseSeed}: ${call(marks)}`;
      assert.equal(
        formulaValue(call(marks)),
        given.reduce<number>((mask, value, index) => mask + (value === null ? 2 ** index : 0), 0),
        label,
      );
      assert.equal(
        formulaValue(call(sum)),
        given.reduce<number>((total, value) => total + (value ?? 0), 0),
        label,
      );
    });
  });
});
