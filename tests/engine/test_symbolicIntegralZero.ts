// INTEG.TEXT of a body that is 0 wherever it has a value: written as itself, so the text is an error where the body is.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue } from "./formulaAnswers.ts";
import { integralOf, valueAt } from "./symbolicIntegralChecks.ts";

const isNumberAt = (text: string, x: number): boolean => typeof valueAt(text, x) === "number";

describe("INTEG.TEXT of a body that is 0 wherever it has a value", () => {
  it("writes the body itself, so the text is an error wherever the body is", () => {
    [
      ["0*LN(x)", "0*LN(x)"],
      ["LN(x)*0", "LN(x)*0"],
      ["-0*LN(x)*SIN(x)", "-0*LN(x)*SIN(x)"],
      ["0/x", "0/x"],
      ["x*0*1/(x-1)", "x*0*1/(x - 1)"],
      ["(x-x)/x", "(x - x)/x"],
      ["0*x/(x^2+1)", "0*x/(x^2 + 1)"],
      ["0/(1/x)", "0/(1/x)"],
      ["0*(1/x)^-1", "0*(1/x)^-1"],
      ["0*x^0", "0*x^0"],
      ["0*POWER(x,0)", "0*POWER(x, 0)"],
    ].forEach(([body = "", expected]) => {
      assert.equal(integralOf(body), expected, body);
      [-1, 0, 1, 2].forEach((x) => assert.equal(isNumberAt(String(expected), x), isNumberAt(body, x), `${body} at ${x}`));
    });
    assert.equal(integralOf("0*LN(x) + x"), "0*LN(x) + 1/2*x^2");
    // A product whose factors with x are such a part together is written as the body groups it, so it overflows alike.
    const withY = (body: string): unknown => formulaValue(`=INTEG.TEXT(LAMBDA(x, y, ${body}))`);
    const at = (text: string): unknown => formulaValue(`=LAMBDA(x, y, ${text})(1E200, 1E-200)`);
    ["y*(x-x)*(1/x)", "-y*(x-x)*x^0", "-(y*(x-x))*(1/x)", "y*x*x*(x-x)*(1/x)", "y*(x-x)*(x*x)*(1/x)", "y*x^40*-(x^40*(x-x))*(1/x)"].forEach((body) => {
      const text = String(withY(body));
      assert.equal(text.replace(/ /g, ""), body, body);
      assert.equal(at(text), at(body), body);
    });
  });

  it("still writes 0 or the rules' text where the body is 0 everywhere or its zero is not a written factor", () => {
    assert.equal(integralOf("0"), "0");
    assert.equal(integralOf("(x-x)*x"), "0");
    assert.equal(integralOf("0*x"), "0");
    // Past the product limit a zero part is declined, written in any of the wrappers hasZeroFactor looks through.
    const capped = `SIN(x)*(0${"*2".repeat(63)})*COS(x)`;
    [capped, `-(${capped})`, `(${capped})/2`, `x*(0${"*1".repeat(62)})*(1/x)`, `LN(x)${"*1".repeat(63)}*0`].forEach((body) =>
      assert.equal(integralOf(body), "#N/A", body),
    );
    const longQuotient = `y*(x-x)*((x${"*1".repeat(63)})/x)`;
    [longQuotient, `-(${longQuotient})`].forEach((body) => assert.equal(formulaValue(`=INTEG.TEXT(LAMBDA(x, y, ${body}))`), "#N/A", body));
    // The limit counts a divisor free of x and a minus around a group, whichever way the product is read.
    const atLimit = `y*(x-x)*(1/x)${"*1".repeat(60)}`;
    assert.equal(String(formulaValue(`=INTEG.TEXT(LAMBDA(x, y, ${atLimit}))`)).replace(/ /g, ""), atLimit);
    const nearLimit = `y*(x-x)*(1/x)${"*1".repeat(59)}`;
    [`${atLimit}*2`, `${atLimit}/2`, `${nearLimit}/2*2`, `2*(${nearLimit}/2)`, `-(${nearLimit}/2)/2`, `y*(-((x-x)${"*x".repeat(63)}))*(1/x)`].forEach((body) =>
      assert.equal(formulaValue(`=INTEG.TEXT(LAMBDA(x, y, ${body}))`), "#N/A", body.slice(0, 20)),
    );
    const longest = `0*LN(x)${"*1".repeat(62)}`;
    assert.equal(integralOf(longest), longest);
    assert.equal(integralOf("(1-1)*LN(x)"), "(1 - 1)*(x*LN(x) - x)");
    // A computed 0 times a ratio is declined where integrating it as 0 would drop a pole, and is 0 where there is none.
    assert.equal(integralOf("(1-1)*(x^40*x^40)*(1/x)"), "#N/A");
    assert.equal(integralOf("(1-1)*(x^40*x^40)*x"), "0");
  });
});
