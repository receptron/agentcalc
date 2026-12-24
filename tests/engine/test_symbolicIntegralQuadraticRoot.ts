// INTEG.TEXT's rule for a polynomial times or over SQRT of a quadratic q (symbolic-integral-quadratic-root.ts). sympy's
// answers are in test_symbolicIntegral.ts's reference suite; here the text's shape, the bodies left at #N/A, and
// generated bodies: F' = f by DERIV.TEXT and F(b) − F(a) against INTEGRATE where q > 0 throughout, and for any q the
// text has a value wherever the body does. Rerun with INTEG_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { baseSeed, coefficient, derivativeMatches, expectGeneratedIntegral, integralOf, SMALL, valueAt } from "./symbolicIntegralChecks.ts";

describe("INTEG.TEXT's rule for a polynomial times or over SQRT of a quadratic", () => {
  it("writes R·√q over the body's q, plus ASINH, the half-angle ATAN or the signed LN form of ∫dx/√q", () => {
    assert.equal(integralOf("SQRT(1 - x^2)"), "1/2*x*SQRT(1 - x^2) + 1/2*(2*ATAN(x/(1 + SQRT(1 - x^2))))");
    assert.equal(integralOf("1/SQRT(1 - x^2)"), "2*ATAN(x/(1 + SQRT(1 - x^2)))");
    assert.equal(integralOf("SQRT(x^2 + 1)"), "1/2*x*SQRT(x^2 + 1) + 1/2*ASINH(x)");
    assert.equal(integralOf("1/SQRT(x^2 + x + 1)"), "ASINH((2*x + 1)/SQRT(3))");
    assert.equal(integralOf("1/SQRT(x^2 - 1)"), "SIGN(x)*LN(ABS(x) + SQRT(x^2 - 1))");
    assert.equal(integralOf("x^2*SQRT(x^2 + 1)"), "(1/4*x^3 + 1/8*x)*SQRT(x^2 + 1) - 1/8*ASINH(x)");
    assert.equal(integralOf("(x^2 + 1)^(-1/2)"), "ASINH(x)");
    // A constant over a half power is read as that power to −1.
    ["1/(x^2 + 1)^(1/2)", "1/POWER(x^2 + 1, 0.5)", "1/SQRT(x^2 + 1)"].forEach((body) => assert.equal(integralOf(body), "ASINH(x)", body));
    // No ∫dx/√q is left, so a q with a double root is fine: x·|x|/2.
    assert.equal(integralOf("(x^2)^0.5"), "1/2*x*SQRT(x^2)");
    // The substitution rule answers first where it fits, its retry with the constant factors included too, so a
    // parameter named like SQRT does not shadow a call it never writes.
    assert.equal(integralOf("x*SQRT(x^2 + 1)"), "1/3*(x^2 + 1)^(3/2)");
    const substituted = "1/300000000000000*(600000000000000*x^2*(600000000000000*x^2)^(-1/2))";
    assert.equal(integralOf("2*x*(600000000000000*x^2)^(-1/2)"), substituted);
    assert.equal(formulaValue("=INTEG.TEXT(LAMBDA(x, sqrt, 2*x*(600000000000000*x^2)^(-1/2)))"), substituted);
  });

  it("has a value at both roots of q where w rounds past ±1, and F' = f between them", () => {
    const body = "SQRT((x - 1)*(6 - x))";
    const text = String(integralOf(body));
    assert.equal(text, "(1/2*x - 7/4)*SQRT((x - 1)*(6 - x)) + 25/8*(2*ATAN((2/5*x - 7/5)/(1 + 2/5*SQRT((x - 1)*(6 - x)))))");
    [1, 6].forEach((root) => assert.equal(typeof valueAt(text, root), "number", `${text} at ${root}`));
    [1.5, 3.5, 5.9].forEach((at) => assert.ok(derivativeMatches(body, text, at), `${text} at ${at}`));
  });

  it("answers #N/A for a double root left in ∫dx/√q, a second root or function, another power of √q, a q that is not exact, or p·q or λ past 10^15", () => {
    [
      "(600000000000000*x + 1)*SQRT(2*x^2)",
      // λ = 10^15 before it is divided by √4.
      "(x + 999999999999999)/SQRT(4*x^2 - 8*x + 5)",
      // An exponent read as ±1/2 exactly that the engine computes 2^-53 off.
      "(x^2 + 1)^(1/2 + (0.1 + 0.2 - 0.3)*2)",
      "(x^2 + 1)^(-1/2 + (0.1 + 0.2 - 0.3)*2)",
      "1/SQRT(x^2)",
      "SQRT(x^2 + 1)*SQRT(x^2 + 2)",
      "SQRT(x^2 + 1)*EXP(x)",
      "SQRT(x^2 + 1)^3",
      "(x^2 + 1)^(3/2)",
      "SQRT(x^3 + 1)",
    ].forEach((body) => assert.equal(integralOf(body), "#N/A", body));
    // A second parameter in q is no exact coefficient.
    assert.equal(formulaValue("=INTEG.TEXT(LAMBDA(x, y, SQRT(y*x^2 + 1)))"), "#N/A");
  });

  it("scales J by 1/√|c| for c other than ±1", () => {
    [
      ["1/SQRT(1 - 2*x^2)", 0.25],
      ["SQRT(3 - 0.5*x^2)", 1.1],
      ["1/SQRT(2*x^2 - 3)", 1.6],
      ["1/SQRT(3*x^2 + 2)", -0.7],
    ].forEach(([body, at]) => assert.ok(derivativeMatches(String(body), String(integralOf(String(body))), Number(at)), String(body)));
  });

  it("integrates p·q up to the degree cap and declines past it", () => {
    const text = integralOf("x^48*SQRT(x^2 + 1)");
    assert.equal(typeof text, "string");
    assert.ok(derivativeMatches("x^48*SQRT(x^2 + 1)", String(text), 0.7), String(text));
    assert.equal(integralOf("x^49*SQRT(x^2 + 1)"), "#N/A");
  });
});

// c·((x + h)² + k) with c, k > 0, so √q is real on every interval the check picks.
const positiveQuadratic = (random: Random): string => `${pick(random, [1, 2, 0.5])}*((x + ${pick(random, SMALL)})^2 + ${pick(random, [1, 2, 0.25])})`;
const polynomial = (random: Random): string => pick(random, ["1", "x", `(${coefficient(random)}*x^2 + 1)`, "(x^3 - x)"]);
const ROOTED: readonly ((random: Random) => string)[] = [
  (random) => `${polynomial(random)}*SQRT(${positiveQuadratic(random)})`,
  (random) => `${polynomial(random)}/SQRT(${positiveQuadratic(random)})`,
];

// Any q with a real root: c·(x − r₁)(x − r₂), opening up or down.
const WIDE_RANGE = 20;
const rootedQuadratic = (random: Random): string => `${pick(random, [1, -1, 2, -0.5])}*(x - ${pick(random, SMALL)})*(x - ${pick(random, [4, -4, 2.5])})`;

describe(`generated polynomials times or over SQRT of a quadratic (seed ${baseSeed}; rerun with INTEG_SEED=${baseSeed})`, () => {
  it("where q > 0: always integrated, with F' = f and F(b) − F(a) = INTEGRATE", () => {
    forTrials(baseSeed + 10, 60, (random) => expectGeneratedIntegral(random, ROOTED));
  });

  it("for any q: the text has a value wherever the body does, and F' = f where q > 0", () => {
    forTrials(baseSeed + 11, 60, (random) => {
      const q = rootedQuadratic(random);
      const body = pick(random, [`${polynomial(random)}*SQRT(${q})`, `${polynomial(random)}/SQRT(${q})`]);
      const text = integralOf(body);
      assert.ok(typeof text === "string" && !text.startsWith("#"), `seed ${baseSeed}: ${body}: ${String(text)}`);
      const at = Math.round((random() * 2 - 1) * WIDE_RANGE * 100) / 100;
      assert.ok(typeof valueAt(body, at) !== "number" || typeof valueAt(text, at) === "number", `seed ${baseSeed}: ${body}: ${text} at ${at}`);
      const inside = valueAt(q, at);
      assert.ok(typeof inside !== "number" || inside <= 0 || derivativeMatches(body, text, at), `seed ${baseSeed}: ${body}: F' of ${text} at ${at}`);
    });
  });
});
