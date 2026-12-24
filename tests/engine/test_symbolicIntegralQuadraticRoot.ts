// INTEG.TEXT's rule for a polynomial times or over SQRT of a quadratic q (symbolic-integral-quadratic-root.ts). sympy's
// answers are in test_symbolicIntegral.ts's reference suite; here the text's shape, the bodies left at #N/A, and
// generated bodies: F' = f by DERIV.TEXT and F(b) − F(a) against INTEGRATE where q > 0 throughout, and for any q the
// text has a value wherever the body does. Rerun with INTEG_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import { baseSeed, coefficient, derivativeMatches, expectGeneratedIntegral, integralOf, SMALL, valueAt } from "./symbolicIntegralChecks.ts";

describe("INTEG.TEXT's rule for a polynomial times or over SQRT of a quadratic", () => {
  it("writes R·√q over the body's q, plus ASINH, ASIN or the signed LN form of ∫dx/√q", () => {
    assert.equal(integralOf("SQRT(1 - x^2)"), "1/2*x*SQRT(1 - x^2) + 1/2*ASIN(x)");
    assert.equal(integralOf("1/SQRT(1 - x^2)"), "ASIN(x)");
    assert.equal(integralOf("SQRT(x^2 + 1)"), "1/2*x*SQRT(x^2 + 1) + 1/2*ASINH(x)");
    assert.equal(integralOf("1/SQRT(x^2 + x + 1)"), "ASINH((2*x + 1)/SQRT(3))");
    assert.equal(integralOf("1/SQRT(x^2 - 1)"), "SIGN(x)*LN(ABS(x) + SQRT(x^2 - 1))");
    assert.equal(integralOf("x^2*SQRT(x^2 + 1)"), "(1/4*x^3 + 1/8*x)*SQRT(x^2 + 1) - 1/8*ASINH(x)");
    assert.equal(integralOf("SQRT(3 + 2*x - x^2)"), "(1/2*x - 1/2)*SQRT(3 + 2*x - x^2) + 2*ASIN(1/2*x - 1/2)");
    assert.equal(integralOf("(x^2 + 1)^(-1/2)"), "ASINH(x)");
    // No ∫dx/√q is left, so a q with a double root is fine: x·|x|/2.
    assert.equal(integralOf("(x^2)^0.5"), "1/2*x*SQRT(x^2)");
    // The substitution rule answers first where it fits.
    assert.equal(integralOf("x*SQRT(x^2 + 1)"), "1/3*(x^2 + 1)^(3/2)");
  });

  it("answers #N/A for a double root left in ∫dx/√q, a second root or function, another power of √q, or a q that is not exact", () => {
    ["1/SQRT(x^2)", "SQRT(x^2 + 1)*SQRT(x^2 + 2)", "SQRT(x^2 + 1)*EXP(x)", "SQRT(x^2 + 1)^3", "(x^2 + 1)^(3/2)", "SQRT(x^3 + 1)", "SQRT(y*x^2 + 1)"].forEach(
      (body) => assert.equal(integralOf(body), "#N/A", body),
    );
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
const polynomial = (random: Random): string => pick(random, ["1", "x", `${coefficient(random)}*x^2 + 1`, "x^3 - x"]);
const ROOTED: readonly ((random: Random) => string)[] = [
  (random) => `${polynomial(random)}*SQRT(${positiveQuadratic(random)})`,
  (random) => `(${polynomial(random)})/SQRT(${positiveQuadratic(random)})`,
];

// Any q with a real root: c·(x − r₁)(x − r₂), opening up or down.
const WIDE_RANGE = 20;
const rootedQuadratic = (random: Random): string => `${pick(random, [1, -1, 2, -0.5])}*(x - ${pick(random, SMALL)})*(x - ${pick(random, [4, -4, 2.5])})`;

describe(`generated polynomials times or over SQRT of a quadratic (seed ${baseSeed}; rerun with INTEG_SEED=${baseSeed})`, () => {
  it("where q > 0: always integrated, with F' = f and F(b) − F(a) = INTEGRATE", () => {
    forTrials(baseSeed + 10, 60, (random) => expectGeneratedIntegral(random, ROOTED));
  });

  it("for any q: the text has a value wherever the body does, and F' = f there", () => {
    forTrials(baseSeed + 11, 60, (random) => {
      const q = rootedQuadratic(random);
      const body = pick(random, [`${polynomial(random)}*SQRT(${q})`, `(${polynomial(random)})/SQRT(${q})`]);
      const text = integralOf(body);
      assert.ok(typeof text === "string" && !text.startsWith("#"), `seed ${baseSeed}: ${body}: ${String(text)}`);
      const at = Math.round((random() * 2 - 1) * WIDE_RANGE * 100) / 100;
      assert.ok(typeof valueAt(body, at) !== "number" || typeof valueAt(text, at) === "number", `seed ${baseSeed}: ${body}: ${text} at ${at}`);
      assert.ok(derivativeMatches(body, text, at), `seed ${baseSeed}: ${body}: F' of ${text} at ${at}`);
    });
  });
});
