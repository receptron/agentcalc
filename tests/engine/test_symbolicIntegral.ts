// INTEG.TEXT, which Excel and Google Sheets do not have. Checked against sympy 1.14.0's integrate
// (fixtures/symbolic-integral-reference.json, from tests/tools/generate_symbolic_integral_reference.py, where each
// value is also checked against scipy's quad): INTEG.TEXT's text, re-entered as a LAMBDA, gives F(b) − F(a) on
// each interval. Then the text's shape, the bodies its rules leave alone (#N/A, never a wrong answer), the
// argument rules, and generated bodies both inside and outside the rules: F' must be f at random points (by
// DERIV.TEXT) and F(b) − F(a) must be INTEGRATE's value. They print their seed (rerun with INTEG_SEED=<seed>).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

// F(b) − F(a) from a few dozen operations against sympy's 30-digit value.
const AGREEMENT = 1e-9;
// F' is DERIV.TEXT's text of F, so its rounding is that of two texts' worth of operations.
const DERIVATIVE_AGREEMENT = 1e-8;
// INTEGRATE's own default tolerance is 1.49E-8.
const QUADRATURE_AGREEMENT = 1e-7;

type Interval = [number, number, number];

interface IntegralCase {
  body: string;
  intervals: Interval[];
}

const isInterval = (value: unknown): value is Interval => Array.isArray(value) && value.length === 3 && value.every((item) => typeof item === "number");

const isIntegralCase = (value: unknown): value is IntegralCase =>
  isObject(value) &&
  typeof Reflect.get(value, "body") === "string" &&
  Array.isArray(Reflect.get(value, "intervals")) &&
  Reflect.get(value, "intervals").every(isInterval);

const cases = referenceCases("symbolic-integral-reference.json", isIntegralCase);

const closeTo = (actual: unknown, expected: number, tolerance: number): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected));

/** INTEG.TEXT's answer for a body in x. */
const integralOf = (body: string): unknown => formulaValue(`=INTEG.TEXT(LAMBDA(x, ${body}))`);

/** The text's value at `point`, re-entered as a LAMBDA. */
const valueAt = (text: string, point: number): unknown => formulaValue(`=LAMBDA(x, ${text})(${point})`);

/** F(b) − F(a) for the text F. */
function difference(text: string, a: number, b: number): unknown {
  const [upper, lower] = [valueAt(text, b), valueAt(text, a)];
  return typeof upper === "number" && typeof lower === "number" ? upper - lower : `${String(lower)}…${String(upper)}`;
}

describe("INTEG.TEXT agrees with sympy's integrate on every interval", () => {
  cases.forEach(({ body, intervals }) => {
    it(body, () => {
      const text = integralOf(body);
      assert.ok(typeof text === "string" && !text.startsWith("#"), `${body}: ${String(text)}`);
      intervals.forEach(([a, b, expected]) => {
        const actual = difference(text, a, b);
        assert.ok(closeTo(actual, expected, AGREEMENT), `${body} on [${a}, ${b}]: ${text} gives ${String(actual)} vs ${expected}`);
      });
    });
  });
});

describe("INTEG.TEXT's text", () => {
  it("leaves out the constant, writes x^-1 as LN(ABS(x)) and works over the LAMBDA's own parameter names", () => {
    assert.equal(integralOf("x*EXP(2*x)"), "1/2*x*EXP(2*x) - 1/4*EXP(2*x)");
    assert.equal(integralOf("x^-1"), "LN(ABS(x))");
    assert.equal(integralOf("3*x^2 - 2*x + 5"), "x^3 - x^2 + 5*x");
    assert.equal(integralOf("7"), "7*x");
    assert.equal(integralOf("0"), "0");
    assert.equal(integralOf("SIN(x)*x"), "-(x*COS(x)) + SIN(x)");
    assert.equal(integralOf("x/(x^2 + 1)"), "1/2*LN(x^2 + 1)");
    assert.equal(integralOf("1/(4*x^2 + 9)"), "1/6*ATAN(2/3*x)");
    assert.equal(integralOf("x^(1/3)"), "3/4*(x*x^(1/3))");
    // x·x^(1/3) keeps the odd root, so F has a value wherever f does: F(−8) = 12.
    assert.equal(valueAt("3/4*(x*x^(1/3))", -8), 12);
    assert.equal(integralOf("1/(POWER(x, 2) + 1)"), "ATAN(x)");
    assert.equal(integralOf("POWER(x, 2)*EXP(x)"), "x^2*EXP(x) - 2*x*EXP(x) + 2*EXP(x)");
    assert.equal(formulaValue("=INTEG.TEXT(LAMBDA(x, y, y*(x*x)))"), "y*(1/3*x^3)");
    assert.equal(formulaValue("=INTEG.TEXT(LAMBDA(Rate, 6*Rate^2))"), "2*Rate^3");
    assert.equal(formulaValue('=INTEG.TEXT(LAMBDA(x, y, y*x^2), "X")'), "y*(1/3*x^3)");
    assert.equal(formulaValue('=INTEG.TEXT(LAMBDA(x, y, y*x^2), "y")'), "1/2*y^2*x^2");
  });

  it("keeps a reference, a name or another parameter as a constant", () => {
    assert.equal(integralOf("A1*x"), "A1*(1/2*x^2)");
    assert.equal(formulaValue("=INTEG.TEXT(LAMBDA(x, y, y*x*EXP(x)))"), "y*(x*EXP(x) - EXP(x))");
    assert.equal(integralOf("2^x"), "2^x/LN(2)");
    assert.equal(integralOf("POWER(2, 2)^x"), "POWER(2, 2)^x/LN(POWER(2, 2))");
    assert.equal(integralOf("POWER(x, 3)"), "1/4*x^4");
    // A power of a linear term is integrated whole, not expanded into terms that cancel.
    assert.equal(integralOf("(x - 1)^50"), "1/51*(x - 1)^51");
    // No two numbers are folded, so a coefficient below 10^15 is never multiplied past it.
    assert.equal(integralOf("999999999999999/(x^2 + 4)"), "999999999999999*(1/2*ATAN(1/2*x))");
    // A number is read as the decimal it is written as, so these cancel exactly.
    assert.equal(integralOf("0.1*x"), "1/20*x^2");
    // A coefficient past 10^15 in the ratio rule falls back to the divisor rule, which writes the body's own numbers.
    assert.equal(integralOf("x/500000000000000"), "1/2*x^2/500000000000000");
    // Two ratios that print alike as fractions are still told apart.
    assert.equal(integralOf("0.5/(5 + x) + EXP(x) + 1/(0.4 + x)"), "1/2*LN(ABS(x + 5)) + EXP(x) + LN(ABS(5*x + 2))");
    assert.equal(integralOf("100000001*x*EXP(100000001*x)"), "x*EXP(100000001*x) - 1/100000001*EXP(100000001*x)");
    assert.equal(integralOf("(10000000.000002 - (10000000 + 0.000002))*6248500000*x"), "0");
    // A factor free of x stays where the body has it, so the text multiplies in the body's order and stays in range.
    const ordered = integralOf("1E-200*EXP(690*x)*1E-200*1E150");
    assert.equal(ordered, "1e-200*(1/690*EXP(690*x))*1e-200*1e+150");
    const atOne = (Math.exp(690) / 690) * 1e-250;
    // A constant is never expanded, so nested powers cost nothing to read: the body's own constant is kept.
    assert.equal(integralOf("x*(2^60^60^60^60^60^60)"), "1/2*x^2*(((((2^60)^60)^60)^60)^60)^60");
    assert.ok(Math.abs(Number(valueAt(String(ordered), 1)) / atOne - 1) < AGREEMENT, String(ordered));
  });

  it("reads -x^2 as Excel does, (-x)^2", () => {
    assert.equal(integralOf("(x + 1)/(-x^2 - 1)"), "LN(ABS(x - 1))");
  });
});

describe("INTEG.TEXT's logarithm and inverse-function rule", () => {
  it("integrates a logarithm or an inverse function of a linear u by parts, keeping the call as the body writes it", () => {
    assert.equal(integralOf("LN(x)"), "x*LN(x) - x");
    // P is shifted to vanish at the root of u, so no LN(ABS(u)) term appears beside LN(u).
    assert.equal(integralOf("LN(2*x + 1)"), "(x + 1/2)*LN(2*x + 1) - x");
    assert.equal(integralOf("x^2*LOG(x, 2)"), "1/3*x^3*LOG(x, 2) - 1/9*x^3/LN(2)");
    assert.equal(integralOf("LOG(x)"), "x*LOG(x) - x/LN(10)");
    assert.equal(integralOf("ATAN(x)"), "x*ATAN(x) - 1/2*LN(x^2 + 1)");
    assert.equal(integralOf("ASIN(x)"), "x*ASIN(x) + SQRT(1 - x^2)");
    assert.equal(integralOf("x*ACOS(x)"), "(1/2*x^2 - 1/4)*ACOS(x) - 1/4*x*SQRT(1 - x^2)");
    assert.equal(formulaValue("=INTEG.TEXT(LAMBDA(x, y, LOG(x, y)))"), "x*LOG(x, y) - x/LN(y)");
    // The body has no value where u ≤ 0, and neither has the text.
    assert.equal(valueAt("x*LN(x) - x", -1), "#NUM!");
    // u is written into SQRT(1 - u^2) and LN(1 - u^2) as the body has it, so where the body rounds u to ±1 or just
    // inside, the text has a value too: ASIN(0.1*16 - 0.6) is π/2, and ATANH(1.4 - 0.1*4) is finite.
    const asin = integralOf("ASIN(0.1*x - 0.6)");
    assert.equal(asin, "(x - 6)*ASIN(0.1*x - 0.6) + 10*SQRT(1 - (0.1*x - 0.6)^2)");
    assert.ok(closeTo(valueAt(String(asin), 16), 5 * Math.PI, AGREEMENT), String(asin));
    assert.equal(typeof valueAt(String(integralOf("ATANH(1.4 - 0.1*x)")), 4), "number");
    // A zero polynomial is declined, as 0 would have a value where LN(x) has none.
    assert.equal(integralOf("(x - x)*LN(x)"), "#N/A");
    // Every coefficient worked on the way keeps below 10^15: Q(t) = 1250000000000000*t^2 here.
    assert.equal(integralOf("x*ASIN(x/50000000)"), "#N/A");
    // The remainder 1100000000000000*t, and x = 10*t - 1000000000000000, are such coefficients too.
    assert.equal(integralOf("(900000000000000 - 600000000000000*x^2)*ATAN(x)"), "#N/A");
    assert.equal(integralOf("(x - x + 0.5)*ATAN(0.1*x + 100000000000000)"), "#N/A");
  });
});

describe("INTEG.TEXT's exponential-times-sine rule", () => {
  it("integrates EXP of a linear u times SIN or COS of a linear v, in either order, keeping both calls' arguments", () => {
    assert.equal(integralOf("EXP(x)*SIN(x)"), "EXP(x)*(1/2*SIN(x) - 1/2*COS(x))");
    assert.equal(integralOf("COS(3*x)*EXP(2*x)"), "EXP(2*x)*(3/13*SIN(3*x) + 2/13*COS(3*x))");
    assert.equal(integralOf("EXP(0.5*x)*COS(x)"), "EXP(0.5*x)*(4/5*SIN(x) + 2/5*COS(x))");
    assert.equal(formulaValue("=INTEG.TEXT(LAMBDA(x, y, y*EXP(-x)*SIN(x)))"), "y*(EXP(-x)*(-(1/2*SIN(x)) - 1/2*COS(x)))");
    // a² + c² is a coefficient worked on the way, so it keeps below 10^15 too.
    assert.equal(integralOf("EXP(100000000*x)*SIN(100000000*x)"), "#N/A");
    // The rule takes one EXP and one SIN or COS, and an exact polynomial besides: a third call or another growth is not.
    [
      "EXP(x)*SIN(x)*COS(x)",
      "LN(x)*EXP(x)*SIN(x)",
      "EXP(x)*EXP(x)*SIN(x)",
      "2^x*SIN(x)",
      "SINH(x)*SIN(x)",
      "EXP(x)*SIN(x^2)",
      "EXP(x + SIGN(x))*COS(x)",
      "EXP(0*x + 1)*SIN(x)",
      "EXP(x)*COS(0*x + 1)",
    ].forEach((body) => assert.equal(integralOf(body), "#N/A", body));
  });
});

describe("INTEG.TEXT's rule for powers and products of SIN and COS", () => {
  it("expands the product into SIN and COS of exact angles and integrates term by term", () => {
    assert.equal(integralOf("SIN(x)^2"), "1/2*x - 1/4*SIN(2*x)");
    assert.equal(integralOf("SIN(x)*COS(x)"), "-(1/4*COS(2*x))");
    assert.equal(integralOf("COS(2*x + 1)^3"), "3/8*SIN(2*x + 1) + 1/24*SIN(6*x + 3)");
    assert.equal(integralOf("POWER(SIN(x), 4)"), "3/8*x - 1/4*SIN(2*x) + 1/32*SIN(4*x)");
    // Angles that cancel to a constant leave a constant times x.
    assert.equal(integralOf("SIN(x - 1)*COS(x + 1)"), "-(1/2*SIN(2)*x) - 1/4*COS(2*x)");
    assert.equal(formulaValue("=INTEG.TEXT(LAMBDA(x, y, 3*SIN(x)*y*COS(x)))"), "-(3*y*(1/4*COS(2*x)))");
    // A lone SIN or COS, or one times a polynomial, keeps the core table's text.
    assert.equal(integralOf("SIN(x)"), "-COS(x)");
    assert.equal(integralOf("x*SIN(x)"), "-(x*COS(x)) + SIN(x)");
  });

  it("answers #N/A for another function, a power that is not a whole number from 1, or a total power past the cap", () => {
    assert.ok(String(integralOf("SIN(x)^12")).startsWith("231/1024*x - 99/512*SIN(2*x)"));
    // A thousand terms are summed in halves, so the text stays within the depth budget.
    const doubling = Array.from({ length: 11 }, (_, k) => `COS(${2 ** k}*x)`).join("*");
    assert.ok(String(integralOf(doubling)).startsWith("1/699392*SIN(683*x)"));
    // A constant angle SIN and COS refuse (2^27 and past) would make the text #NUM! at every x.
    assert.equal(integralOf("COS(x - 70000000)*COS(x + 70000000)"), "#N/A");
    assert.equal(integralOf("COS(x - 60000000)*COS(x + 60000000)"), "1/2*COS(120000000)*x + 1/4*SIN(2*x)");
    [
      "LN(x)*SIN(x)^2",
      "SIN(x)^-1",
      "SIN(x)^0.5",
      "SIN(x)^x",
      "SIN(x)^0",
      "SIN(x)^13",
      "SIN(x)^6*COS(x)^7",
      "TAN(x)*SIN(x)",
      "SIN(x)*SINH(x)",
      "SIN(x^2)*COS(x)",
      "SIN(0*x + 1)*COS(x)",
    ].forEach((body) => assert.equal(integralOf(body), "#N/A", body));
  });
});

describe("INTEG.TEXT's rule for a polynomial times EXP·SIN, EXP·COS or a product of SIN and COS", () => {
  it("integrates by parts through the exact expansion, the polynomial in any position", () => {
    assert.equal(integralOf("x*EXP(x)*SIN(x)"), "EXP(x)*(1/2*x*SIN(x) + (-(1/2*x) + 1/2)*COS(x))");
    assert.equal(integralOf("x*SIN(x)^2"), "1/4*x^2 + (-(1/4*x*SIN(2*x)) - 1/8*COS(2*x))");
    assert.equal(integralOf("(x^2 - 1)*SIN(x)*COS(x)"), "(-(1/4*x^2) + 1/4)*COS(2*x) + 1/4*x*SIN(2*x) + 1/8*COS(2*x)");
    // A constant angle leaves its SIN or COS beside ∫p.
    assert.equal(integralOf("x*COS(x)*COS(x + 1)"), "COS(1)*(1/4*x^2) + (1/4*x*SIN(2*x + 1) + 1/8*COS(2*x + 1))");
    // Without a polynomial, the texts of the earlier rules are kept.
    assert.equal(integralOf("EXP(x)*SIN(x)"), "EXP(x)*(1/2*SIN(x) - 1/2*COS(x))");
    assert.equal(integralOf("x*SIN(x)"), "-(x*COS(x)) + SIN(x)");
  });

  it("answers #N/A for a zero polynomial, a degree past the parts cap, another factor or a constant angle past the limit", () => {
    [
      "(x - x)*SIN(x)^2",
      "(x - x)*EXP(x)*SIN(x)",
      "x^51*SIN(x)^2",
      "x^51*EXP(x)*COS(x)",
      "x*EXP(x)*SIN(x)*COS(x)",
      "x*COS(x - 70000000)*COS(x + 70000000)",
    ].forEach((body) => assert.equal(integralOf(body), "#N/A", body));
  });
});

const POLE_DISTANCE = 1e-6;
// The first-order term ln(ε/2) is off from the exact value by about ε²/12, far below this.
const POLE_AGREEMENT = 1e-9;
const PAST_COSH_RANGE = 1000;
// About 1.3E-6 past −π/2, written in the 15 digits the engine reads a literal to.
const NEAR_SEC_POLE = -1.570795;
// Twice the smallest normal double is the least u whose half the engine keeps; a u below it halves to 0.
const SMALLEST_HALVABLE = 5e-308;
const BELOW_HALVABLE = 4e-308;
const LARGE_DOUBLE = 1e308;

describe("INTEG.TEXT's rule for TAN, COT, SEC, CSC and TANH of a linear u", () => {
  it("writes the logarithm over the body's own u, divided by the slope", () => {
    assert.equal(integralOf("TAN(x)"), "-LN(ABS(COS(x)))");
    assert.equal(integralOf("COT(2*x + 1)"), "1/2*LN(ABS(SIN(2*x + 1)))");
    assert.equal(integralOf("CSC(-x)"), "-LN(ABS(TAN(-(x/2))))");
    assert.equal(integralOf("SEC(x/3)"), "3*LN(ABS(TAN(x/3/2 + PI()/4)))");
    assert.equal(integralOf("TANH(2*x)"), "1/2*(ABS(2*x) + LN((1 + EXP(-ABS(2*x))^2)/2))");
    assert.equal(formulaValue("=INTEG.TEXT(LAMBDA(x, y, y*SEC(x)))"), "y*LN(ABS(TAN(x/2 + PI()/4)))");
    assert.equal(integralOf("TAN(x)^2"), "TAN(x) - x");
    assert.equal(integralOf("SEC(2*x + 1)^2"), "1/2*TAN(2*x + 1)");
    assert.equal(integralOf("CSC(x/3)^2"), "-3*COT(x/3)");
    assert.equal(integralOf("POWER(COT(-x), 2)"), "COT(-x) - x");
    assert.equal(formulaValue("=INTEG.TEXT(LAMBDA(x, y, y*COT(x)^2))"), "y*(-COT(x) - x)");
  });

  it("keeps its digits near a pole of SEC and CSC, and stays finite where COSH would overflow", () => {
    // ln|sec u + tan u| at u = −π/2 + ε is ln(ε/2) to first order; SEC + TAN would subtract two numbers near 1/ε.
    const near = Number(valueAt(String(integralOf("SEC(x)")), NEAR_SEC_POLE));
    assert.ok(Math.abs(near - Math.log((NEAR_SEC_POLE + Math.PI / 2) / 2)) < POLE_AGREEMENT, String(near));
    const nearZero = Number(valueAt(String(integralOf("CSC(x)")), POLE_DISTANCE));
    assert.ok(Math.abs(nearZero - Math.log(POLE_DISTANCE / 2)) < POLE_AGREEMENT, String(nearZero));
    // COSH overflows from about 710 on; ln cosh u is |u| − ln 2 there.
    assert.equal(valueAt(String(integralOf("TANH(x)")), PAST_COSH_RANGE), PAST_COSH_RANGE - Math.LN2);
    assert.equal(valueAt(String(integralOf("TANH(x)")), -PAST_COSH_RANGE), PAST_COSH_RANGE - Math.LN2);
    // EXP(−|u|) is squared rather than raised to −2|u|, which would overflow at the largest doubles.
    assert.equal(valueAt(String(integralOf("TANH(x)")), LARGE_DOUBLE), LARGE_DOUBLE);
  });

  it("documents CSC's one gap: a u so small that u/2 is rounded to 0 by the engine's arithmetic", () => {
    assert.equal(valueAt(String(integralOf("CSC(x)")), SMALLEST_HALVABLE), Math.log(SMALLEST_HALVABLE / 2));
    assert.equal(valueAt(String(integralOf("CSC(x)")), BELOW_HALVABLE), "#NUM!");
  });

  it("answers #N/A for a polynomial factor, a power other than a square, or a slope that is not exact, and #VALUE! for a call DERIV.TEXT does not read", () => {
    ["x*TAN(x)", "TAN(x)^3", "SEC(x)^-2", "x*TANH(x)^2", "x^2*SEC(x)^2", "TAN(x^2)", "TAN(0*x + 1)", "TAN(y*x)", "TANH(x)*COS(x)"].forEach((body) =>
      assert.equal(formulaValue(`=INTEG.TEXT(LAMBDA(x, y, ${body}))`), "#N/A", body),
    );
    ["COTH(x)", "SECH(x)", "CSCH(x)"].forEach((body) => assert.equal(formulaValue(`=INTEG.TEXT(LAMBDA(x, y, ${body}))`), "#VALUE!", body));
  });
});

describe("INTEG.TEXT by parts for a polynomial of degree at most 1 times SEC², CSC², SEC·TAN or CSC·COT, and TANH²", () => {
  it("writes W(x)·F(u) and the logarithm of F, folding their signs", () => {
    assert.equal(integralOf("x*SEC(x)^2"), "x*TAN(x) + LN(ABS(COS(x)))");
    assert.equal(integralOf("SEC(x)^2*x"), "x*TAN(x) + LN(ABS(COS(x)))");
    assert.equal(integralOf("x*SEC(x)*SEC(x)"), "x*TAN(x) + LN(ABS(COS(x)))");
    assert.equal(integralOf("(2*x + 3)*SEC(2*x + 1)^2"), "(x + 3/2)*TAN(2*x + 1) + 1/2*LN(ABS(COS(2*x + 1)))");
    assert.equal(integralOf("x*CSC(x)^2"), "-(x*COT(x)) + LN(ABS(SIN(x)))");
    assert.equal(integralOf("x*SEC(x)*TAN(x)"), "x*SEC(x) - LN(ABS(TAN(x/2 + PI()/4)))");
    assert.equal(integralOf("TAN(3*x)*SEC(3*x)*(x - 1)"), "(1/3*x - 1/3)*SEC(3*x) - 1/9*LN(ABS(TAN(3*x/2 + PI()/4)))");
    assert.equal(integralOf("x*CSC(x)*COT(x)"), "-(x*CSC(x)) + LN(ABS(TAN(x/2)))");
    assert.equal(integralOf("x/2*SEC(x/3)^2"), "3/2*x*TAN(x/3) + 9/2*LN(ABS(COS(x/3)))");
  });

  it("writes a constant times SEC·TAN or CSC·COT, and TANH², without a logarithm", () => {
    assert.equal(integralOf("SEC(x)*TAN(x)"), "SEC(x)");
    assert.equal(integralOf("CSC(2*x)*COT(2*x)"), "-(1/2)*CSC(2*x)");
    assert.equal(integralOf("TANH(x)^2"), "x - TANH(x)");
    assert.equal(integralOf("TANH(2*x + 1)^2"), "x - 1/2*TANH(2*x + 1)");
    assert.equal(integralOf("3*TANH(x)^2"), "3*(x - TANH(x))");
  });

  it("answers #N/A past degree 1, for two arguments, or for a product it does not integrate", () => {
    [
      "x^2*SEC(x)^2",
      "x*SEC(x)*TAN(2*x)",
      "x*SEC(x + 1)*TAN(x)",
      "x*SEC(x)^3",
      "x*TAN(x)^2",
      "x*TANH(x)^2",
      "x*COS(x)*SEC(x)^2",
      "x*SEC(x)*COT(x)",
      "x*SEC(x^2)^2",
      "SEC(x/10)*TAN(0.1*x)",
      "x*SEC(2*x)*TAN(x*2)",
    ].forEach((body) => assert.equal(integralOf(body), "#N/A", body));
  });
});

describe("the bodies outside INTEG.TEXT's rules", () => {
  it("answer #N/A, including a step or a comparison that would make a straight-line rule wrong", () => {
    [
      "EXP(x^2)",
      "LN(x)*SIN(x)^2",
      "TAN(x)*COS(x)",
      "x*EXP(x)*SIN(x)*COS(x)",
      "1/(x^3 + 2)",
      "ABS(x)",
      "SIGN(x)",
      "LN(x^2)",
      "EXP(x)*LN(x)",
      "x*TAN(x)",
      "ACOSH(x)",
      "SQRT(x)*x",
      "SQRT(x^2 + 1)",
      "1/SQRT(x)",
      "x^x",
      "SIN(SIN(x))",
      "EXP(x + SIGN(x))",
      "EXP(x + (x > 0))",
      "(x > 0)*EXP(x)",
      "SIGN(x)*EXP(x)",
      "IF(x > 0, x, 0)",
      "IF(x > 0, x, 0)*COS(x)",
      "(x + SIGN(x))^2*EXP(x)",
      "x^2/x*EXP(x)",
      "(x^2)^0.5",
      "1/(x + SIGN(x))",
      "EXP(x)/x",
      // A slope, an exponent or a coefficient must be an exact number: a parameter, rounding or a coefficient past 10^15 is no straight line.
      "EXP(y*x)",
      "LN(y*x)",
      "LOG(x, x)",
      "LN(x + SIGN(x))",
      "LN(x)*ATAN(x)",
      "ASIN(0.1*x + 0.2*x - 0.3*x)",
      "EXP(0.1*x + 0.2*x - 0.3*x)",
      "x^1E16",
      "(x^((10^18 + 1)/10^18) - x)*10^18",
      "x*EXP(100000001*x)",
      "1/(x^2 + 1E200*x + 1)",
      "10^15*x^1E15",
      "(2 - 1)^x",
      "(1 - 1)^x",
      "(x^1E-16*x - x)*10^14",
      "EXP(0)^x",
      "TRUE^x",
      "1E309",
      "y^x",
      "(1 + 0^0)^x",
      "x^POWER(0, 0)",
      "x^(-100000000/0.0000001)",
      "(1 + 1E-14 - (0.1 + 0.2 - 0.3)*180)^x",
      "FALSE^x",
      "(1 + 1/10^20)^x",
    ].forEach((body) => assert.equal(formulaValue(`=INTEG.TEXT(LAMBDA(x, y, ${body}))`), "#N/A", body));
    // A parameter named like a function called in the body or the answer would shadow the call.
    ["=INTEG.TEXT(LAMBDA(cos, SIN(cos)))", "=INTEG.TEXT(LAMBDA(x, sin, SIN(x)))"].forEach((formula) => assert.equal(formulaValue(formula), "#N/A", formula));
    assert.equal(formulaValue("=INTEG.TEXT(LAMBDA(Rate, 6*Rate^2))"), "2*Rate^3");
  });
});

describe("the arguments", () => {
  it("answer #VALUE! for a body DERIV.TEXT cannot read, a bad or repeated parameter name or a LAMBDA of the wrong shape", () => {
    [
      "=INTEG.TEXT(LAMBDA(x, SUM(x)))",
      '=INTEG.TEXT(LAMBDA(x, x & "a"))',
      '=INTEG.TEXT(LAMBDA(x, x^2), "z")',
      "=INTEG.TEXT(LAMBDA(x, x^2), 1)",
      "=INTEG.TEXT(LAMBDA(1))",
      "=INTEG.TEXT(5)",
      "=INTEG.TEXT(LAMBDA(x, SIN(x, 2)))",
      "=INTEG.TEXT(LAMBDA(x, x, 1))",
      "=INTEG.TEXT(LAMBDA(x, X, 1))",
    ].forEach((formula) => assert.equal(formulaValue(formula), "#VALUE!", formula));
  });

  it("refuses a wrong argument count", () => {
    ["=INTEG.TEXT()", '=INTEG.TEXT(LAMBDA(x, x), "x", 1)'].forEach((formula) => assert.ok(String(formulaValue(formula)).startsWith("#"), formula));
  });

  it("answers #NUM! for an answer past the size budget, and #N/A where a coefficient would reach 10^15", () => {
    const sum = Array.from({ length: 150 }, (_, k) => `x^17*EXP(x + ${k})`).join(" + ");
    assert.equal(integralOf(sum), "#NUM!");
    const seventeen = integralOf("x^17*EXP(x)");
    assert.ok(typeof seventeen === "string" && seventeen.includes("355687428096000*EXP(x)"), String(seventeen));
    // 18! is past 10^15, and the engine reads a written number to 15 digits, so the sum is not written.
    assert.equal(integralOf("x^18*EXP(x)"), "#N/A");
    assert.equal(integralOf("x^51*EXP(x)"), "#N/A");
    assert.equal(integralOf("1/(x - 1)^70"), "#N/A");
    // A power past degree 60 is declined before it is expanded.
    assert.equal(integralOf("((x + 1)^50)^60 + x + x + x + x"), "#N/A");
    // Partial fractions stop at a denominator of degree 30, and a ratio met again down a chain is not worked again.
    assert.equal(integralOf(`1/(x^30 + (x + 1)^24 + (x - 2)^15 + 1)${"+0".repeat(150)}`), "#N/A");
    assert.equal(integralOf("1/(x^60 + (x + 1)^49 + 1) + 0 + 0 + 0 + 0"), "#N/A");
    assert.equal(integralOf(`1/(x^30 + (x + 1)^24 + (x - 2)^15 + 1)${"+1".repeat(150)}`), "#N/A");
    // A product of many factors is declined before it is rebuilt as one deep chain or tried factor by factor.
    const group = `(${Array.from({ length: 64 }, () => "x").join("*")})`;
    assert.equal(integralOf(Array.from({ length: 128 }, () => group).join("*")), "#N/A");
    const linear = (k: number): string => `(${Array.from({ length: 32 }, (_, i) => `(x+${32 * k + i})`).join("*")})`;
    assert.equal(integralOf(Array.from({ length: 32 }, (_, k) => linear(k)).join("*")), "#N/A");
  });
});

// Generated bodies inside the rules: a sum of terms, each a coefficient times one shape below.
const SMALL = [1, 2, 3, 0.5, 1.5, -1, -2, -0.5];
const FUNCTIONS = ["EXP", "SIN", "COS", "SINH", "COSH"];

const coefficient = (random: Random): string => `(${pick(random, SMALL)})`;
const linear = (random: Random): string => `(${pick(random, SMALL)}*x + ${pick(random, SMALL)})`;
const polynomial = (random: Random): string => `(${coefficient(random)}*x^${pick(random, [1, 2, 3])} + ${coefficient(random)}*x + ${coefficient(random)})`;

const ENTIRE_SHAPES: readonly ((random: Random) => string)[] = [
  (random) => `x^${pick(random, [0, 1, 2, 3, 4])}`,
  (random) => `${linear(random)}^${pick(random, [2, 3, 5])}`,
  (random) => `${pick(random, FUNCTIONS)}(${linear(random)})`,
  (random) => `${polynomial(random)}*${pick(random, FUNCTIONS)}(${linear(random)}/2)`,
  (random) => `${pick(random, FUNCTIONS)}(${linear(random)})*${polynomial(random)}`,
  (random) => `${pick(random, [2, 3, 0.5])}^${linear(random)}`,
  (random) => `EXP(${linear(random)}/2)*${pick(random, ["SIN", "COS"])}(${linear(random)})`,
  (random) => `${pick(random, ["SIN", "COS"])}(${linear(random)})*EXP(${linear(random)}/2)`,
  (random) => `${pick(random, ["SIN", "COS"])}(${linear(random)})^${pick(random, [2, 3, 4])}`,
  (random) => `${pick(random, ["SIN", "COS"])}(${linear(random)})^${pick(random, [1, 2])}*${pick(random, ["SIN", "COS"])}(${linear(random)})`,
  (random) => `${polynomial(random)}*EXP(${linear(random)}/2)*${pick(random, ["SIN", "COS"])}(${linear(random)})`,
  (random) => `${pick(random, ["SIN", "COS"])}(${linear(random)})^2*${polynomial(random)}`,
  (random) => `${pick(random, ["SIN", "COS"])}(${linear(random)})*${polynomial(random)}*${pick(random, ["SIN", "COS"])}(${linear(random)})`,
  (random) => `TANH(${linear(random)})`,
];

// A logarithm or inverse function whose u stays inside its domain for every point in [−4, 4].
const INVERSE_CALLS: readonly ((random: Random) => string)[] = [
  (random) => `${pick(random, ["LN", "LOG10"])}(${pick(random, [0.5, 1, -0.5, -1])}*x + 5)`,
  (random) => `LOG(${pick(random, [0.5, 1])}*x + 5, ${pick(random, [2, 3, 0.5])})`,
  (random) => `${pick(random, ["ATAN", "ASINH"])}(${linear(random)})`,
  (random) => `${pick(random, ["ASIN", "ACOS", "ATANH"])}(x/8 + ${pick(random, [0, 0.25, -0.25])})`,
  // u reaches ±1 at the ends of [−4, 4], where ASIN and ACOS still have a value.
  (random) => `${pick(random, ["ASIN", "ACOS"])}(${pick(random, [0.25, -0.25])}*x)`,
];
const inverseCall = (random: Random): string => pick(random, INVERSE_CALLS)(random);

// TAN, COT, SEC or CSC whose u stays on one branch, between two poles, for every point in [−4, 4].
const TANGENT_CALLS: readonly ((random: Random) => string)[] = [
  (random) => `${pick(random, ["TAN", "SEC"])}(${pick(random, [0.25, -0.25])}*x + ${pick(random, [0, 0.25, -0.25])})`,
  (random) => `${pick(random, ["COT", "CSC"])}(${pick(random, [0.125, -0.125])}*x + ${pick(random, [1, 1.5, 2])})`,
];
const tangentCall = (random: Random): string => pick(random, TANGENT_CALLS)(random);
// Any branch: the text must have a value wherever the body does, poles crossed.
const WIDE_RANGE = 50;

const INVERSE_SHAPES: readonly ((random: Random) => string)[] = [
  inverseCall,
  (random) => `${polynomial(random)}*${inverseCall(random)}`,
  (random) => `${inverseCall(random)}*x^${pick(random, [1, 2, 3])}`,
];

/** A sum of one to three terms, each a coefficient times a shape. */
const generatedBody = (random: Random, shapes: readonly ((random: Random) => string)[]): string =>
  Array.from({ length: 1 + Math.floor(random() * 3) }, () => `${coefficient(random)}*${pick(random, shapes)(random)}`).join(" + ");

/** F' against f at a point, both through the engine; true where f has no value there. */
function derivativeMatches(body: string, text: string, point: number): boolean {
  const expected = valueAt(body, point);
  if (typeof expected !== "number") return true;
  const derivativeText = formulaValue(`=DERIV.TEXT(LAMBDA(x, ${text}))`);
  return typeof derivativeText === "string" && closeTo(valueAt(derivativeText, point), expected, DERIVATIVE_AGREEMENT);
}

/** Whether DERIV.TEXT's F' has a value at the point: x*x^0.5 has none at 0, where its derivative divides by x^0.5. */
const derivativeDefined = (text: string, at: number): boolean => {
  const derivativeText = formulaValue(`=DERIV.TEXT(LAMBDA(x, ${text}))`);
  return typeof derivativeText === "string" && typeof valueAt(derivativeText, at) === "number";
};

/** F(b) − F(a) against INTEGRATE's value; true where INTEGRATE answers no number. */
function integralMatches(body: string, text: string, a: number, b: number): boolean {
  const expected = formulaValue(`=INTEGRATE(LAMBDA(x, ${body}), ${a}, ${b})`);
  return typeof expected !== "number" || closeTo(difference(text, a, b), expected, QUADRATURE_AGREEMENT);
}

const POINT_RANGE = 4;
// A point inside [−POINT_RANGE, POINT_RANGE] by this factor stays off the ends, where u = ±1.
const INTERIOR = 0.99;
const point = (random: Random): number => Math.round((random() * 2 - 1) * POINT_RANGE * 100) / 100;

const baseSeed = Number(process.env["INTEG_SEED"] ?? Date.now() % 1_000_000);

describe(`generated bodies (seed ${baseSeed}; rerun with INTEG_SEED=${baseSeed})`, () => {
  it("inside the rules: always integrated, with F' = f and F(b) − F(a) = INTEGRATE", () => {
    forTrials(baseSeed, 60, (random) => {
      const body = generatedBody(random, ENTIRE_SHAPES);
      const text = integralOf(body);
      assert.ok(typeof text === "string" && !text.startsWith("#"), `seed ${baseSeed}: ${body}: ${String(text)}`);
      const [a, b] = [point(random), point(random)];
      assert.ok(derivativeMatches(body, text, a), `seed ${baseSeed}: ${body}: F' of ${text} at ${a}`);
      assert.ok(integralMatches(body, text, a, b), `seed ${baseSeed}: ${body}: ${text} on [${a}, ${b}]`);
    });
  });

  it("logarithms and inverse functions times a polynomial: always integrated, with F' = f and F(b) − F(a) = INTEGRATE", () => {
    forTrials(baseSeed + 3, 60, (random) => {
      const body = generatedBody(random, INVERSE_SHAPES);
      const text = integralOf(body);
      assert.ok(typeof text === "string" && !text.startsWith("#"), `seed ${baseSeed}: ${body}: ${String(text)}`);
      // DERIV.TEXT's F′ divides by √(1 − u²), so the derivative is compared inside the range, where |u| < 1.
      const [a, b] = [point(random) * INTERIOR, point(random)];
      assert.ok(derivativeMatches(body, text, a), `seed ${baseSeed}: ${body}: F' of ${text} at ${a}`);
      assert.ok(integralMatches(body, text, a, b), `seed ${baseSeed}: ${body}: ${text} on [${a}, ${b}]`);
      // Wherever the body has a value, the text has one, the ends of the range included.
      [a, b, -POINT_RANGE, POINT_RANGE].forEach((at) =>
        assert.ok(typeof valueAt(body, at) !== "number" || typeof valueAt(text, at) === "number", `seed ${baseSeed}: ${body}: ${text} at ${at}`),
      );
    });
  });

  it("ratios of polynomials: always integrated, with F' = f away from the poles", () => {
    forTrials(baseSeed + 1, 40, (random) => {
      const body = rationalBody(random);
      const text = integralOf(body);
      assert.ok(typeof text === "string" && !text.startsWith("#"), `seed ${baseSeed}: ${body}: ${String(text)}`);
      [point(random), point(random)].forEach((at) => assert.ok(derivativeMatches(body, text, at), `seed ${baseSeed}: ${body}: F' of ${text} at ${at}`));
    });
  });

  // An error is no wrong answer (F may fail where f does), so only the points where F has a value are held.
  it("any body: #N/A, or an F with F' = f and F(b) − F(a) = INTEGRATE wherever f, F and F' are finite", () => {
    forTrials(baseSeed + 2, 300, (random) => {
      const body = randomTree(random, TREE_DEPTH);
      const text = integralOf(body);
      if (text === "#N/A" || text === "#NUM!") return;
      assert.ok(typeof text === "string" && !text.startsWith("#"), `seed ${baseSeed}: ${body}: ${String(text)}`);
      const [a, b] = [point(random), point(random)];
      const answered = [a, b].every((at) => typeof valueAt(text, at) === "number");
      assert.ok(!answered || !derivativeDefined(text, a) || derivativeMatches(body, text, a), `seed ${baseSeed}: ${body}: F' of ${text} at ${a}`);
      assert.ok(!answered || !finiteAcross(body, a, b) || integralMatches(body, text, a, b), `seed ${baseSeed}: ${body}: ${text} on [${a}, ${b}]`);
    });
  });
});

// Generated ratios: a polynomial over a product of linear and quadratic factors.
const factor = (random: Random): string =>
  random() < 0.5 ? `(x - ${pick(random, SMALL)})` : `(x^2 + ${pick(random, SMALL)}*x + ${pick(random, [1, 2, 3, 5])})`;
const rationalBody = (random: Random): string =>
  `${polynomial(random)}/(${Array.from({ length: 1 + Math.floor(random() * 3) }, () => factor(random)).join("*")})`;

// Generated trees over everything DERIV.TEXT reads, steps and comparisons included.
const TREE_DEPTH = 3;
const TREE_CALLS = ["EXP", "SIN", "COS", "SINH", "COSH", "SQRT", "ABS", "SIGN", "LN", "LOG10", "TAN", "ATAN", "ASIN", "ACOS", "ATANH", "ASINH", "ACOSH"];
const OPERATORS = ["+", "-", "*", "/", "^"];

function randomTree(random: Random, depth: number): string {
  const shape = depth === 0 ? 0 : Math.floor(random() * 5);
  const below = (): string => randomTree(random, depth - 1);
  if (shape === 0) return random() < 0.6 ? "x" : String(pick(random, SMALL));
  if (shape === 1) return `${pick(random, TREE_CALLS)}(${below()})`;
  if (shape === 2) return `(${below()} > ${below()})`;
  if (shape === 3) return `IF(${below()} > 0, ${below()}, ${below()})`;
  const operator = pick(random, OPERATORS);
  return operator === "^" ? `(${below()})^${pick(random, [2, 3, -1, 0.5])}` : `(${below()} ${operator} ${below()})`;
}

const GRID = 40;
// Past this the quadrature of a near-singular f is no check on F.
const LARGEST_SAMPLE = 1e6;

/** f finite and moderate on a grid over [a, b], so INTEGRATE's value is a fair check. */
function finiteAcross(body: string, a: number, b: number): boolean {
  return Array.from({ length: GRID + 1 }, (_, k) => valueAt(body, a + ((b - a) * k) / GRID)).every(
    (value) => typeof value === "number" && Math.abs(value) < LARGEST_SAMPLE,
  );
}

describe(`generated TAN, COT, SEC and CSC bodies (seed ${baseSeed}; rerun with INTEG_SEED=${baseSeed})`, () => {
  it("TAN, COT, SEC and CSC of a linear u: always integrated, with F' = f and F(b) − F(a) = INTEGRATE on a branch", () => {
    forTrials(baseSeed + 5, 60, (random) => {
      const body = generatedBody(random, [tangentCall, (inner) => `${tangentCall(inner)}^2`]);
      const text = integralOf(body);
      assert.ok(typeof text === "string" && !text.startsWith("#"), `seed ${baseSeed}: ${body}: ${String(text)}`);
      const [a, b] = [point(random), point(random)];
      assert.ok(derivativeMatches(body, text, a), `seed ${baseSeed}: ${body}: F' of ${text} at ${a}`);
      assert.ok(integralMatches(body, text, a, b), `seed ${baseSeed}: ${body}: ${text} on [${a}, ${b}]`);
    });
  });

  it("TAN, COT, SEC and CSC on any branch: the text has a value wherever the body does, and F' = f there", () => {
    forTrials(baseSeed + 6, 60, (random) => {
      const body = `${pick(random, ["TAN", "COT", "SEC", "CSC"])}(${linear(random)})${pick(random, ["", "^2"])}`;
      const text = integralOf(body);
      assert.ok(typeof text === "string" && !text.startsWith("#"), `seed ${baseSeed}: ${body}: ${String(text)}`);
      const at = Math.round((random() * 2 - 1) * WIDE_RANGE * 100) / 100;
      assert.ok(typeof valueAt(body, at) !== "number" || typeof valueAt(text, at) === "number", `seed ${baseSeed}: ${body}: ${text} at ${at}`);
      assert.ok(derivativeMatches(body, text, at), `seed ${baseSeed}: ${body}: F' of ${text} at ${at}`);
    });
  });
});

// g(u) a product the by-parts rule takes, u on one branch across [−4, 4].
const SECANT_PRODUCTS: readonly ((random: Random) => string)[] = [
  (random) => {
    const u = `${pick(random, [0.25, -0.25])}*x + ${pick(random, [0, 0.25, -0.25])}`;
    return pick(random, [`SEC(${u})^2`, `SEC(${u})*TAN(${u})`, `TAN(${u})*SEC(${u})`]);
  },
  (random) => {
    const u = `${pick(random, [0.125, -0.125])}*x + ${pick(random, [1, 1.5, 2])}`;
    return pick(random, [`CSC(${u})^2`, `CSC(${u})*COT(${u})`, `COT(${u})*CSC(${u})`]);
  },
];
const TANH_SHARE = 0.2;
// p·g(u) for p of degree at most 1, or TANH² of a linear u, which takes no polynomial factor.
const secantPartsBody = (random: Random): string =>
  random() < TANH_SHARE ? `TANH(${linear(random)})^2` : `(${coefficient(random)}*x + ${coefficient(random)})*${pick(random, SECANT_PRODUCTS)(random)}`;

describe(`generated polynomial times SEC², CSC², SEC·TAN, CSC·COT and TANH² bodies (seed ${baseSeed}; rerun with INTEG_SEED=${baseSeed})`, () => {
  it("always integrated, with F' = f and F(b) − F(a) = INTEGRATE on a branch", () => {
    forTrials(baseSeed + 7, 60, (random) => {
      const body = generatedBody(random, [secantPartsBody]);
      const text = integralOf(body);
      assert.ok(typeof text === "string" && !text.startsWith("#"), `seed ${baseSeed}: ${body}: ${String(text)}`);
      const [a, b] = [point(random), point(random)];
      assert.ok(derivativeMatches(body, text, a), `seed ${baseSeed}: ${body}: F' of ${text} at ${a}`);
      assert.ok(integralMatches(body, text, a, b), `seed ${baseSeed}: ${body}: ${text} on [${a}, ${b}]`);
    });
  });
});

// Rounds to 2 + 1 in the engine: (0.1 + 0.2 − 0.3) is 2⁻⁵⁴ there, not 0.
const COMPUTED_THREE = "(2+(0.1+0.2-0.3)*2^30*2^24)";

describe("INTEG.TEXT reads a constant written as arithmetic only where the engine computes the same value", () => {
  it("answers #N/A for a constant the engine computes otherwise: an exponent read as 2 but computed as 3, or a 0 that is not", () => {
    [
      `x^${COMPUTED_THREE}`,
      `POWER(x, ${COMPUTED_THREE})`,
      `SIN(x)^${COMPUTED_THREE}`,
      `TAN(x)^${COMPUTED_THREE}`,
      `x*SIN(x)^${COMPUTED_THREE}`,
      "x^((0.1+0.2-0.3)*2^54)",
      // A step below the smallest normal double, which the engine flushes to 0, and a step the engine answers #DIV/0!.
      "x^(2+(0.1+0.2-0.3)*2^30*2^24-(0.1+0.2-0.3)^19*((1+(0.1+0.2-0.3)*2^30*2^24)^18)^54*2^30*2^24)",
      "x^((1/(1-(0.1+0.2-0.3)*2^30*2^24))^0)",
      // A negative base to 0.3/0.1, which the engine computes just below 3: #NUM! there, not (−2)³.
      "x^((-2)^(0.3/0.1))",
      // A subnormal fractional power and a subnormal difference, which the engine keeps and scales back up to 1.
      "x^(2+(0.1+0.2-0.3)^(19+(0.1+0.2-0.3)*2^30*2^23)*((1+(0.1+0.2-0.3)*2^30*2^24)^18)^54*2^40*2^41)",
      "x^(2+((0.1+0.2-0.3)^18*2^-48-(0.1+0.2-0.3)^18*2^-48*(1-(0.1+0.2-0.3)*16))*((1+(0.1+0.2-0.3)*2^30*2^24)^18)^54*2^49*2^49)",
      // The engine's unary minus keeps that subnormal power positive, so the sum is not 0.
      "x^(2+((0.1+0.2-0.3)^(19+(0.1+0.2-0.3)*2^30*2^23)+(-((0.1+0.2-0.3)^(19+(0.1+0.2-0.3)*2^30*2^23))))*((1+(0.1+0.2-0.3)*2^30*2^24)^18)^54*2^40*2^40)",
      // An odd root of a negative subnormal to a power near −1, infinite and so #NUM! in the engine, then ^0.
      "x^(POWER((0.1+0.2-0.3)*2^30*2^24-1-(0.1+0.2-0.3)^(19+(0.1+0.2-0.3)*2^30*2^23),-0.3/0.1/3)^0)",
      "1/(x^2+(0.1+0.2-0.3))",
      "(x+1*(0.1+0.2-0.3))^2",
    ].forEach((body) => assert.equal(integralOf(body), "#N/A", body));
  });

  it("keeps such a factor as written, in front, where it is free of x", () => {
    assert.equal(integralOf("(0.1+0.2-0.3)*2^54*x"), "(0.1 + 0.2 - 0.3)*2^54*(1/2*x^2)");
    assert.equal(integralOf("EXP(x)*((0.1+0.2-0.3)*2^54)"), "EXP(x)*((0.1 + 0.2 - 0.3)*2^54)");
  });

  it("keeps a product free of x whole between factors with x, so its steps run in the body's order", () => {
    const big = "(1+(0.1+0.2-0.3)*2^30*2^24)";
    const one = `(0.1+0.2-0.3)^18*((0.1+0.2-0.3)^2*(${big}^18)^54)*(${big}^2)^54`;
    assert.equal(formulaValue(`=LET(x, 1, ${one})`), 1);
    const integral = integralOf(`x*(${one})*x`);
    assert.equal(formulaValue(`=LET(x, 1, ${integral})`), 1 / 3, String(integral));
    assert.equal(integralOf("x*(2*3)*x"), "2*x^3");
  });

  it("still counts each written factor of such a product toward the limit of 64", () => {
    const twos = (count: number): string => Array.from({ length: count }, () => "2").join("*");
    // SIN, COS and the twos: 64 factors as written are integrated, 65 are not, grouped or signed.
    assert.ok(!String(integralOf(`SIN(x)*(${twos(62)})*COS(x)`)).startsWith("#"));
    assert.equal(integralOf(`SIN(x)*(${twos(63)})*COS(x)`), "#N/A");
    assert.equal(integralOf(`-SIN(x)*(${twos(63)})*COS(x)`), "#N/A");
  });

  it("still reads a constant the engine reaches up to rounding exactly", () => {
    assert.equal(integralOf("(0.1+0.2)*x"), "3/20*x^2");
    assert.equal(integralOf("x^(4/2)"), "1/3*x^3");
    assert.equal(integralOf("x^(0.1+0.2)"), "10/13*(x*x^(0.1 + 0.2))");
    assert.equal(integralOf("(x+1)^3*0.1"), "1/40*x^4 + 1/10*x^3 + 3/20*x^2 + 1/10*x");
    // A step inside may cancel as long as the part as a whole agrees.
    assert.equal(integralOf("(x+(1-(0.1+0.2-0.3)))^2"), "1/3*(x + (1 - (0.1 + 0.2 - 0.3)))^3");
    assert.equal(integralOf("x^(((0.1+0.2-0.3)-0.1)-0.2)"), "10/7*(x*x^(0.1 + 0.2 - 0.3 - 0.1 - 0.2))");
  });
});

// A unary minus on a factor, or a constant factor written after the ones with x: the same rules, read through the sign.
// A large trailing constant would amplify the rounding of F' where f cancels to 0; the explicit tests cover one.
const SIGNED_SHAPES: readonly ((random: Random) => string)[] = [
  (random) => `-${pick(random, FUNCTIONS)}(${linear(random)})*${polynomial(random)}`,
  (random) => `${polynomial(random)}*-${pick(random, FUNCTIONS)}(${linear(random)})`,
  (random) => `-${pick(random, ["SIN", "COS"])}(${linear(random)})*${pick(random, ["SIN", "COS"])}(${linear(random)})`,
  (random) => `-EXP(${linear(random)}/2)*-${pick(random, ["SIN", "COS"])}(${linear(random)})`,
  (random) => `${polynomial(random)}*${pick(random, FUNCTIONS)}(${linear(random)})*${pick(random, [3, 0.5, -2])}`,
  (random) => `${pick(random, ["SIN", "COS"])}(${linear(random)})*${pick(random, ["SIN", "COS"])}(${linear(random)})*${coefficient(random)}`,
];

describe(`generated bodies with a unary minus or a trailing constant (seed ${baseSeed}; rerun with INTEG_SEED=${baseSeed})`, () => {
  it("always integrated, with F' = f and F(b) − F(a) = INTEGRATE", () => {
    forTrials(baseSeed + 8, 60, (random) => {
      const body = generatedBody(random, SIGNED_SHAPES);
      const text = integralOf(body);
      assert.ok(typeof text === "string" && !text.startsWith("#"), `seed ${baseSeed}: ${body}: ${String(text)}`);
      const [a, b] = [point(random), point(random)];
      assert.ok(derivativeMatches(body, text, a), `seed ${baseSeed}: ${body}: F' of ${text} at ${a}`);
      assert.ok(integralMatches(body, text, a, b), `seed ${baseSeed}: ${body}: ${text} on [${a}, ${b}]`);
    });
  });
});

// Deep enough that integrating each inner product once per path, rather than once, would not finish.
const DEEP_NESTING = 40;

describe("INTEG.TEXT reads a unary minus on a factor and a constant factor written last", () => {
  it("takes a unary minus among the factors out as one sign", () => {
    assert.equal(integralOf("-SIN(x)*COS(x)"), "1/4*COS(2*x)");
    assert.equal(integralOf("SIN(x)*-COS(x)"), "1/4*COS(2*x)");
    assert.equal(integralOf("-SIN(x)*-COS(x)"), "-(1/4*COS(2*x))");
    assert.equal(integralOf("-EXP(x)*SIN(x)"), "-(EXP(x)*(1/2*SIN(x) - 1/2*COS(x)))");
    assert.equal(formulaValue("=INTEG.TEXT(LAMBDA(x, y, y*-SIN(x)*COS(x)))"), "y*(1/4*COS(2*x))");
  });

  it("keeps the answers it gave before for a minus it already read", () => {
    assert.equal(integralOf("-x*EXP(x)"), "-(x*EXP(x)) + EXP(x)");
    assert.equal(integralOf("-(SIN(x)*COS(x))"), "1/4*COS(2*x)");
    assert.equal(integralOf("x*EXP(x)*3"), "(x*EXP(x) - EXP(x))*3");
  });

  it("integrates all the factors together when a constant written last would need a coefficient past 10^15", () => {
    const expected = "x*EXP(100000000*x) - 1/100000000*EXP(100000000*x)";
    assert.equal(integralOf("x*EXP(100000000*x)*100000000"), expected);
    assert.equal(integralOf("100000000*x*EXP(100000000*x)"), expected);
  });

  it("answers #N/A where the factors are still outside the rules", () => {
    ["-x*TAN(x)", "-LN(x)*SIN(x)", "x*-EXP(x^2)", "EXP(x^2)*3", "-(x*TAN(x))*2"].forEach((body) => assert.equal(integralOf(body), "#N/A", body));
    // Each fallback reaches the same inner products again; they are integrated once, so this answers at once.
    assert.equal(integralOf(`${"2*-(".repeat(DEEP_NESTING)}ABS(x)${")".repeat(DEEP_NESTING)}`), "#N/A");
  });
});
