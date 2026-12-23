// INTEG.TEXT reads a sum with x as a constant only where an identity the engine keeps shows it is one (#344).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { integralOf } from "./symbolicIntegralChecks.ts";

// E and D read as 2 on paper; the engine computes neither as 2 (D at some x only).
const E_THREE = "(2+(0*x+0.1+0.2-0.3)*2^30*2^24)";
const D_NOT_TWO = "(2+(x/10-0.1*x)*2^30*2^24)";
// Enough factors of 10^14 to lift a subnormal part to the size of its terms.
const AMPLIFYING_STEPS = 22;

describe("INTEG.TEXT reads a part with x as a constant only where an identity the engine keeps shows it is one", () => {
  it("answers #N/A for a sum with x read as a constant that no identity shows the engine computes", () => {
    [
      ...["x+1-x", "(x+1)*(x-1) - x^2", "(1/x+1/x)-2/x"],
      ...[`x^${E_THREE}`, `${E_THREE}*x*EXP(x)`, `TAN(x)^${E_THREE}`, E_THREE, `x^${D_NOT_TWO}`, `${D_NOT_TWO}*x*EXP(x)`],
      ...["(x/10-0.1*x)*2^54", "(x+0.1-x-0.1)*2^54", "(x/10-0.1*x)*2^54+x^2", "(0.1+0.2)*x-0.3*x+1", "0.1*x^2+0.2*x^2-0.3*x^2"],
      ...["((0*x+1)/10*3-0.3)*2^54", "(x/(0.1+0.2)-x/0.3)*2^54", "((0*x+0.3)^3-0.027)*2^58", "((0.3*x)^3-0.027*x^3)*2^58"],
      ...["(1/(10*x)*3-3/(10*x))*2^54", "(1/(10/x)*3-0.3*x)*2^54", "(1/(10*x)+2/(10*x)-3/(10*x))*2^54"],
      ...["((0*x+2)^(2+(0.1+0.2-0.3)*16)-4)*2^48", "(x+1)^(0*x+(-1+1/2^46-(0.1+0.2-0.3)*256))", "x^(0*x-1+1/100000000000000)"],
      // Over one divisor only where the numerators cancel by an identity, the divisor written alike.
      ...["((0.1+0.2)*x/(x+1)+(-0.3)*x/(x+1))*2^54+x", "(1)*x/(x^2+1)+(-1)*x/(1+x^2)+x", "(x+1)/(x^2+1)+(-(x+1))/(x^2+1)+x"],
      // Three terms that cancel only on paper: at a subnormal-scale x the engine flushes some products and not others.
      ...["(1)*x^3/(x^4 + 3) + (1)*x^3/(x^4 + 3) + (-2)*x^3/(x^4 + 3)", "(-1)*x^3 + (-2)*x^3 + (3)*x^3", "(1)*x^0+(1)*x^2+(-1)*x^2"],
      // Equal squares written differently: a constant sum with no identity behind it.
      "(-2)*(1*x + 0.5)^2 + (2)*(-1*x + -0.5)^2",
    ].forEach((body) => assert.equal(integralOf(body), "#N/A", body));
  });

  it("declines c·V against V, V^1 against V, and a + -a for a part V that can be subnormal, where the engine flushes one side", () => {
    const amplified = "*1E14".repeat(AMPLIFYING_STEPS);
    const [v, w] = ["(x^60-0.999*x^60)", "(x^60-0.9999*x^60)"];
    [`(${v}-1*${v})`, `(${v}-${v}^1)`, `(${w} + -${w})`, `(1000*${w}^1-1000*${w})`, `(${v}/(x+2)-1*${v}/(x+2))`].forEach((part) =>
      assert.equal(integralOf(`${part}${amplified}`), "#N/A", part),
    );
    assert.equal(integralOf("x*EXP(x^2+0*(x+1-x))"), "#N/A");
    // Scales that round to one double, exactly unequal: the engine has 0, the exact reading is not constant.
    const differences = "((100020370075/10000037)*x^2-(100020380077/10000038)*x^2)-((100000370001/10000037)*x^2-(100000380001/10000038)*x^2)";
    assert.equal(integralOf(`(${differences})*1E14`), "#N/A");
  });

  it("reads a - a, c·x - c·x, 0·f, 0/f and a/a, and a constant the engine computes up to rounding", () => {
    assert.equal(integralOf("2*x^1 + -2*x + 1.5"), "3/2*x");
    assert.equal(integralOf("x - x + 2"), "2*x");
    // The parameter written as x, x^1, 1*x or x*1 on either side of a unary minus; any other part is declined.
    ["x^1 + -x", "1*x + -x", "-x + x^1", "-(x^1) + x", "x*1 + -(1*x)", "2*(1*x)-2*x", "2*(x*1)-2*x", "(x*1)^1-x"].forEach((body) =>
      assert.equal(integralOf(body), "0", body),
    );
    ["(x+1) + -(x+1)", "2*x + -(2*x)"].forEach((body) => assert.equal(integralOf(body), "#N/A", body));
    assert.equal(integralOf("(0.1*x+0.2*x)-(0.1*x+0.2*x)"), "0");
    // 0 wherever it has a value but #DIV/0! at 0, so it is its own antiderivative rather than 0.
    assert.equal(integralOf("(1/x+1/x)-(1/x+1/x)"), "1/x + 1/x - (1/x + 1/x)");
    // x/x reads as 1 but is #DIV/0! at 0, which the text x would drop (#405).
    assert.equal(integralOf("x/x"), "#N/A");
    // Read as 0 but not written as a polynomial, so kept as written: a ratio can lose a divisor's zeros.
    assert.equal(integralOf("(0*x+7)/100-7/100"), "(0*x + 7)/100 - 7/100");
    assert.equal(integralOf("(0*x+0.9)^4-0.6561+x"), "1/2*x^2");
    assert.equal(integralOf("(x-x)^60^60^60^60"), "0");
    assert.equal(integralOf("x^(0*x+0.1+0.2+0.7)"), "1/2*x^2");
    assert.equal(integralOf("x^(0*x+0.1+0.2)"), "10/13*(x*x^(0*x + 0.1 + 0.2))");
    // Its reading cancels a divisor x^2 + 1, which is declined however rarely the engine's rounded x^2 + 1 is 0.
    assert.equal(integralOf("x/(1+0/(3/(x^2+1)))"), "#N/A");
    // c·V ∓ ±c·V over one divisor, nested too: the engine divides a value and its negation to a result and its negation.
    // The pair is 0 wherever it has a value but #NUM! where x^3 and x^4 overflow, so it is its own antiderivative.
    assert.equal(integralOf("(1)*x^3/(x^4 + 2) + (-1)*x^3/(x^4 + 2) + (1)*x^3/(x^4 + 5)"), "1*x^3/(x^4 + 2) + -1*x^3/(x^4 + 2) + 1/4*LN(ABS(x^4 + 5))");
    assert.equal(
      integralOf("(-1)*x^3/(x^4 + 5) + (1)*x^3/(x^4 + 5) + (-2)*(2*x + 0)*0.5^(1*x^2 + 0*x + -2)"),
      "-1*x^3/(x^4 + 5) + 1*x^3/(x^4 + 5) - 2*(0.5^(1*x^2 + 0*x + -2)/LN(0.5))",
    );
    // Read whole, the sum would cancel the pair's divisors, so its terms are integrated one by one, the pair as itself.
    assert.equal(integralOf("((3*x)/(x+5))/(x^2+1) + (((-3)*x)/(x+5))/(x^2+1) + x"), "3*x/(x + 5)/(x^2 + 1) + -3*x/(x + 5)/(x^2 + 1) + 1/2*x^2");
    assert.equal(integralOf("x/(x^2+1) + (-x)/(x^2+1) + x"), "x/(x^2 + 1) + -x/(x^2 + 1) + 1/2*x^2");
    assert.equal(integralOf("2*x/(x+1)-x*2/(x+1) + x"), "2*x/(x + 1) - x*2/(x + 1) + 1/2*x^2");
  });

  it("still reads parts with x that do not read as a constant, as before", () => {
    assert.equal(integralOf("100000000000001*x-99999999999999*x"), "x^2");
    assert.equal(integralOf("0.5/(x-1) - 0.5/(x+1)"), "1/2*LN(ABS(x - 1)) - 1/2*LN(ABS(x + 1))");
    assert.equal(integralOf("LN((0.1+0.2)*x)"), "x*LN((0.1 + 0.2)*x) - x");
    assert.equal(integralOf("(0*x+1)+(0.1+0.2-0.3)"), "x + (0.1 + 0.2 - 0.3)*x");
    assert.equal(integralOf("1^(0.1*3*10)*x"), "1/2*x^2");
  });
});
