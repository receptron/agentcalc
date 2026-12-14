// A LAMBDA called with more or fewer arguments than it has parameters is #VALUE! where the call is
// written, through a name as well as inline, so IFERROR around it answers as in Excel.
// The generated check: a call answers the body's value exactly when the count matches, and #VALUE!
// otherwise. Rerun with ARGUMENT_COUNT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";
import { exceedsLambdaParameters } from "../../src/engine/lambdaParameters.ts";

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

// Excel's LAMBDA takes 253 parameters; one written with more is #VALUE!, called or not, whatever its parameters are named.
const MOST_PARAMETERS = 253;
type Naming = "optional" | "required" | "invalid";

/** A LAMBDA of `count` parameters answering its first: x, or B1 (no valid name) for "invalid", then v_0, v_1, …. */
function lambdaOf(count: number, naming: Naming, body = "x"): string {
  const rest = Array.from({ length: count - 1 }, (_, at) => (naming === "required" ? `v_${at}` : `[v_${at}]`));
  return `LAMBDA(${[naming === "invalid" ? "B1" : "x", ...rest].join(",")},${body})`;
}

const fives = (count: number): string => Array.from({ length: count }, () => "5").join(",");

/** Each way a LAMBDA is written, called or read, and what it answers there. */
const USES: readonly (readonly [string, (lambda: string, count: number) => string])[] = [
  ["alone", (lambda) => `=${lambda}`],
  ["called with one argument", (lambda) => `=${lambda}(5)`],
  ["called with every argument", (lambda, count) => `=${lambda}(${fives(count)})`],
  ["called through LET", (lambda) => `=LET(y,${lambda},y(5))`],
  ["called inside arithmetic", (lambda) => `=${lambda}(5)+1`],
  ["given to MAP", (lambda) => `=MAP({5},${lambda})`],
  ["given to BYROW", (lambda) => `=BYROW({5},${lambda})`],
  ["read by DERIV.TEXT", (lambda) => `=DERIV.TEXT(${lambda.replace(/,x\)$/, ",x*x)")})`],
  ["read by CURVEFIT", (lambda) => `=CURVEFIT({1,2,3},{2,4,6},${lambda})`],
];

describe("a LAMBDA with more parameters than a LAMBDA takes", () => {
  (["optional", "required", "invalid"] as const).forEach((naming) => {
    [MOST_PARAMETERS + 1, MOST_PARAMETERS + 2].forEach((count) => {
      it(`is #VALUE! wherever it is written, ${count} parameters named ${naming}`, () => {
        USES.forEach(([use, formula]) => assert.equal(formulaValue(formula(lambdaOf(count, naming), count)), "#VALUE!", use));
      });
    });
  });

  it("calls the choice IF or CHOOSE makes, chosen or not", () => {
    const lambda = lambdaOf(MOST_PARAMETERS + 1, "optional");
    [`=IF(FALSE,${lambda},LAMBDA(x,x))(5)`, `=CHOOSE(2,${lambda},LAMBDA(x,x))(5)`, `=LET(f,IF(FALSE,${lambda},LAMBDA(x,x)),f(5))`].forEach((formula) =>
      assert.equal(formulaValue(formula), 5, formula),
    );
    assert.equal(formulaValue(`=IF(FALSE,${lambda},ABS)(-5)`), 5);
    [`=IF(TRUE,${lambda},LAMBDA(x,x))(5)`, `=CHOOSE(1,${lambda},LAMBDA(x,x))(5)`, `=LET(f,IF(TRUE,${lambda},LAMBDA(x,x)),f(5))`].forEach((formula) =>
      assert.equal(formulaValue(formula), "#VALUE!", formula),
    );
  });

  it("is an error IFERROR catches and TYPE reports, not a function value", () => {
    const lambda = lambdaOf(MOST_PARAMETERS + 1, "optional");
    assert.equal(formulaValue(`=IFERROR(${lambda}(5),99)`), 99);
    assert.equal(formulaValue(`=IFERROR(${lambda}(5)+1,99)`), 99);
    assert.equal(formulaValue(`=IFERROR(LET(y,${lambda},SUM(y(5))),99)`), 99);
    assert.equal(formulaValue(`=TYPE(${lambda}(5))`), 16);
  });

  it("answers as before at the most parameters a LAMBDA takes", () => {
    const optional = lambdaOf(MOST_PARAMETERS, "optional");
    assert.equal(formulaValue(`=${optional}`), "#CALC!");
    [`=${optional}(5)`, `=LET(y,${optional},y(5))`, `=MAP({5},${optional})`, `=BYROW({5},${optional})`].forEach((formula) =>
      assert.equal(formulaValue(formula), 5, formula),
    );
    assert.equal(formulaValue(`=${lambdaOf(MOST_PARAMETERS, "required")}(${fives(MOST_PARAMETERS)})`), 5);
    assert.equal(formulaValue(`=DERIV.TEXT(${lambdaOf(MOST_PARAMETERS, "required", "x*x")})`), "x + x");
    const invalid = lambdaOf(MOST_PARAMETERS, "invalid");
    assert.equal(formulaValue(`=${invalid}`), "#CALC!");
    [`=${invalid}(5)`, `=LET(y,${invalid},y(5))`, `=MAP({5},${invalid})`].forEach((formula) => assert.equal(formulaValue(formula), "#NAME?", formula));
  });

  it("counts parameters, not the calculation", () => {
    assert.equal(exceedsLambdaParameters(0), false);
    assert.equal(exceedsLambdaParameters(MOST_PARAMETERS), false);
    assert.equal(exceedsLambdaParameters(MOST_PARAMETERS + 1), true);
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
