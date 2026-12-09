// A LAMBDA called with more or fewer arguments than it has parameters is #VALUE! where the call is
// written, through a name as well as inline, so IFERROR around it answers as in Excel.
// The generated check: a call answers the body's value exactly when the count matches, and #VALUE!
// otherwise. Rerun with ARGUMENT_COUNT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

describe("a wrong argument count", () => {
  it("is #VALUE! through a name, where it was #NAME?", () => {
    assert.equal(formulaValue("=LET(g,LAMBDA(x,x),g(1,2))"), "#VALUE!");
    assert.equal(formulaValue("=LET(g,LAMBDA(x,y,x+y),g(1))"), "#VALUE!");
    assert.equal(formulaValue("=LET(g,LAMBDA(x,x),g(1,2)+1)"), "#VALUE!");
    assert.equal(formulaValue("=LET(g,LAMBDA(x,x),f,LAMBDA(h,h(1,2)),f(g))"), "#VALUE!");
  });

  it("is an error IFERROR can catch, inline as well", () => {
    assert.equal(formulaValue('=LET(g,LAMBDA(x,x),IFERROR(g(1,2),"z"))'), "z");
    assert.equal(formulaValue('=IFERROR(LAMBDA(x,x)(1,2),"z")'), "z");
    assert.equal(formulaValue("=ISERROR(LAMBDA(x,x)(1,2))"), true);
  });

  it("leaves a matching call, and an argument written empty, as they were", () => {
    assert.equal(formulaValue("=LET(g,LAMBDA(x,x),g(5))"), 5);
    assert.equal(formulaValue("=LET(g,LAMBDA(x,y,ISOMITTED(y)),g(1,))"), true);
    assert.equal(formulaValue("=LAMBDA(x,x*2)(3)"), 6);
  });
});

const baseSeed = Number(process.env["ARGUMENT_COUNT_SEED"] ?? Date.now() % 1_000_000);
const PARAMETERS = ["p", "q", "s", "t"];

describe(`argument counts, generated (seed ${baseSeed})`, () => {
  it("a call answers the sum of its arguments when the count matches, and #VALUE! otherwise", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 60 }).forEach(() => {
      const params = PARAMETERS.slice(0, 1 + Math.floor(random() * PARAMETERS.length));
      const given = Array.from({ length: Math.floor(random() * (PARAMETERS.length + 2)) }, () => 1 + Math.floor(random() * 9));
      const inline = random() < 0.5;
      const lambda = `LAMBDA(${params.join(",")},${params.join("+")})`;
      const formula = inline ? `=${lambda}(${given.join(",")})` : `=LET(g,${lambda},g(${given.join(",")}))`;
      const matches = given.length === params.length;
      const expected = matches ? given.reduce((total, value) => total + value, 0) : "#VALUE!";
      // One parameter called with empty brackets is one argument left out, not a wrong count.
      if (params.length === 1 && given.length === 0) return;
      assert.equal(formulaValue(formula), expected, `seed ${baseSeed}: ${formula}`);
    });
  });
});
