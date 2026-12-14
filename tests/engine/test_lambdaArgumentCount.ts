// A LAMBDA called with more or fewer arguments than it has parameters is #VALUE! where the call is
// written, through a name as well as inline, so IFERROR around it answers as in Excel.
// The generated check: a call answers the body's value exactly when the count matches, and #VALUE!
// otherwise. Rerun with ARGUMENT_COUNT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";
import { exceedsLambdaArguments, LAMBDA_MOST_ARGUMENTS } from "../../src/engine/lambdaParameters.ts";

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

describe("a LAMBDA with more parameters than LAMBDA takes", () => {
  const parameters = (count: number) => Array.from({ length: count }, (_, at) => `v_${at + 1}`).join(",");
  const ones = (count: number) => Array.from({ length: count }, () => "1").join(",");
  const most = LAMBDA_MOST_ARGUMENTS - 1;

  it("is held to LAMBDA's argument count when it is called where it is written, or through a name", () => {
    const written = `LAMBDA(${parameters(most + 1)},v_1)`;
    const alone = formulaValue(`=${written}`);
    assert.equal(alone, "#ERROR!");
    assert.equal(formulaValue(`=${written}(${ones(most + 1)})`), alone);
    assert.equal(formulaValue(`=LET(f,${written},f(${ones(most + 1)}))`), alone);
    assert.equal(formulaValue(`=IFERROR(${written}(${ones(most + 1)}),"caught")`), alone);
  });

  it("is held to it where a function reads it as a callee or a model, its extra parameters optional", () => {
    const optional = (count: number) => ["v_1", ...Array.from({ length: count - 1 }, (_, at) => `[v_${at + 2}]`)].join(",");
    const alone = formulaValue(`=LAMBDA(${optional(most + 1)},v_1)`);
    assert.equal(alone, "#ERROR!");
    [
      `=MAP({5},LAMBDA(${optional(most + 1)},v_1))`,
      `=BYROW({5},LAMBDA(${optional(most + 1)},v_1))`,
      `=REDUCE(0,{5},LAMBDA(a_1,${optional(most)},a_1+v_1))`,
    ].forEach((formula) => assert.equal(formulaValue(formula), alone, formula));
    const model = ["x", ...Array.from({ length: most }, (_, at) => `a_${at}`)].join(",");
    assert.equal(formulaValue(`=DERIV.TEXT(LAMBDA(${model},x*x))`), alone);
    assert.equal(formulaValue(`=CURVEFIT({1,2,3},{2,4,6},LAMBDA(${model},a_0*x))`), alone);
  });

  it("is read as before as a callee or a model at the most parameters LAMBDA takes", () => {
    const optional = ["v_1", ...Array.from({ length: most - 1 }, (_, at) => `[v_${at + 2}]`)].join(",");
    assert.deepEqual(formulaValue(`=MAP({5},LAMBDA(${optional},v_1))`), 5);
    const model = ["x", ...Array.from({ length: most - 1 }, (_, at) => `a_${at}`)].join(",");
    assert.equal(formulaValue(`=DERIV.TEXT(LAMBDA(${model},x*x))`), "x + x");
  });

  it("is called as before at the most parameters LAMBDA takes", () => {
    const written = `LAMBDA(${parameters(most)},v_1+v_${most})`;
    assert.equal(formulaValue(`=${written}(${ones(most)})`), 2);
    assert.equal(formulaValue(`=LET(f,${written},f(${ones(most)}))`), 2);
  });

  it("counts the calculation with the parameters", () => {
    const named = (count: number) => Array.from({ length: count }, (_, at) => ({ name: `v_${at}`, optional: at % 2 === 1 }));
    assert.equal(exceedsLambdaArguments(named(0)), false);
    assert.equal(exceedsLambdaArguments(named(most)), false);
    assert.equal(exceedsLambdaArguments(named(most + 1)), true);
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
