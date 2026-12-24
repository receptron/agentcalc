// INTEG.TEXT's rule for p/(a·xⁿ + b)ᵐ, n ≥ 3 (symbolic-integral-binomial.ts): its text, the answers it leaves to the
// earlier rules, its value at a rounded real root, F′ = f and INTEGRATE over generated binomials and their powers,
// and the shapes it declines. Rerun with INTEG_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answerBeside } from "./formulaAnswers.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import { baseSeed, coefficient, derivativeMatches, integralMatches, integralOf, point } from "./symbolicIntegralChecks.ts";

const ODD_DEGREES = [3, 5, 7];
const EVEN_DEGREES = [4, 6, 8];
const CONSTANTS = [1, 2, 3, 0.5, 7];
const POWERS = [2, 3];

/** c·xʲ/(a·xⁿ + b), j < n: a monomial over a binomial with b ≠ 0 shares no factor, which the reader would decline. */
function binomialBody(random: Random, n: number, sign: 1 | -1): string {
  const power = Math.floor(random() * n);
  const numerator = power === 0 ? `${coefficient(random)}` : `${coefficient(random)}*x^${power}`;
  return `${numerator}/(${pick(random, CONSTANTS)}*x^${n} + ${sign * pick(random, CONSTANTS)})`;
}

describe("INTEG.TEXT's rule for a binomial a·xⁿ + b in a denominator", () => {
  it("writes each root pair's LN and ATAN over t = x/R, and a real root through LN(ABS(a·xⁿ + b))", () => {
    assert.equal(
      integralOf("1/(x^3 + 2)"),
      "1/6*2^(1/3)*LN(ABS(x^3 + 2)) + (-(1/6*2^(1/3)*COS(1/3*PI())) - 1/6*2^(1/3))*LN((x/2^(1/3) - COS(1/3*PI()))^2 + SIN(1/3*PI())^2) + 1/3*2^(1/3)*SIN(1/3*PI())*ATAN((x/2^(1/3) - COS(1/3*PI()))/SIN(1/3*PI()))",
    );
    assert.equal(integralOf("1/(x^4 - 2)"), "1/8*2^(1/4)*LN(ABS((x/2^(1/4) - 1)/(x/2^(1/4) + 1))) - 1/4*2^(1/4)*ATAN(x/2^(1/4))");
    assert.equal(integralOf("x/(x^4 + 1)"), "1/2*ATAN((x - COS(1/4*PI()))/SIN(1/4*PI())) - 1/2*ATAN((x - COS(3/4*PI()))/SIN(3/4*PI()))");
    // A numerator of degree n or more leaves its polynomial part to the power rule.
    assert.equal(integralOf("x^5/(x^3 + 2)"), "1/3*x^3 - 2/3*LN(ABS(x^3 + 2))");
    const several = "(x^4 - 2*x + 3)/(2*x^5 - 7)";
    assert.ok(derivativeMatches(several, String(integralOf(several)), 0.4), several);
  });

  it("keeps the earlier rules' texts, the substitution's included", () => {
    assert.equal(integralOf("x^2/(x^3 + 2)"), "1/3*LN(ABS(x^3 + 2))");
    assert.equal(integralOf("x^3/(x^4 + 1)"), "1/4*LN(ABS(x^4 + 1))");
    assert.equal(integralOf("1/(x^2 - 2)"), "LN(ABS((2*x - SQRT(8))/(2*x + SQRT(8))))/SQRT(8)");
  });

  it("has a value at the double nearest a lone real root, and inherits the quadratic's limit at two", () => {
    const text = (body: string): string => String(integralOf(body));
    const at = (x: number, body: string): unknown => answerBeside([x], `=LAMBDA(x, ${body})(A1)`);
    assert.equal(typeof at(-Math.cbrt(3), "1/(x^3 + 3)"), "number");
    assert.equal(typeof at(-Math.cbrt(3), text("1/(x^3 + 3)")), "number");
    // As for 1/(x^2 - 2), t rounds to 1 there, so the text is an error where the body is not.
    assert.equal(at(2 ** (1 / 4), text("1/(x^4 - 2)")), "#NUM!");
    assert.equal(at(Math.SQRT2, text("1/(x^2 - 2)")), "#NUM!");
  });

  it("reduces the ratio before it, and keeps the degree cap across split divisors", () => {
    assert.equal(integralOf("(x^7 + 1)/(x^7 + 1)^2"), integralOf("1/(x^7 + 1)"));
    assert.equal(integralOf("1/(x^16 - 2)/(x^16 + 2)"), "#N/A");
  });

  it(`differentiates back to the body and agrees with INTEGRATE (seed ${baseSeed})`, () => {
    forTrials(baseSeed + 11, 40, (random) => {
      const n = pick(random, [...ODD_DEGREES, ...EVEN_DEGREES]);
      const body = binomialBody(random, n, random() < 0.5 ? 1 : -1);
      const text = String(integralOf(body));
      assert.ok(!text.startsWith("#"), `seed ${baseSeed}: ${body}: ${text}`);
      assert.ok(derivativeMatches(body, text, point(random)), `seed ${baseSeed}: ${body}: F' of ${text}`);
    });
    // Without a real root the body is smooth on the whole line, so any interval can be integrated.
    forTrials(baseSeed + 12, 20, (random) => {
      const body = binomialBody(random, pick(random, EVEN_DEGREES), 1);
      const [a, b] = [point(random), point(random)];
      assert.ok(integralMatches(body, String(integralOf(body)), a, b), `seed ${baseSeed}: ${body} on [${a}, ${b}]`);
    });
  });

  it("answers #N/A for a power of another irreducible base, another irreducible factor, a degree past 30 or a parameter", () => {
    ["1/(x^5 + x + 3)^2", "1/(x^5 + x + 3)", "1/(x^31 + 2)", "1/(x^3 + y)", "1/((x^3 + 2)*(x^3 + 3)*(x^5 + x + 3))"].forEach((body) =>
      assert.equal(integralOf(body), "#N/A", body),
    );
    // n·b is the residues' denominator, so the text is #N/A from there on, and one unwritable summand is never dropped.
    assert.notEqual(integralOf("x/(x^5 + 199999999999999)"), "#N/A");
    assert.equal(integralOf("x/(x^5 + 200000000000000)"), "#N/A");
    assert.equal(integralOf("(1 + x/200000000000000)/(x^5 + 1)"), "#N/A");
  });
});

describe("INTEG.TEXT's rule for a power of a binomial a·xⁿ + b", () => {
  it("writes a power of the binomial as Hermite's rational part and the rule's text for the rest", () => {
    const square = String(integralOf("1/(x^3 + 2)^2"));
    assert.ok(square.startsWith("1/6*x/(x^3 + 2) + "), square);
    assert.ok(derivativeMatches("1/(x^3 + 2)^2", square, 0.4), square);
    assert.equal(integralOf("x^2/(x^3 + 2)^2"), "-(1/3)*(x^3 + 2)^-1");
    // x^7 + 1 is reducible, so APART splits its square into non-binomial parts and the whole ratio is reduced instead.
    ["1/(3*x^7 + 3)^2", "x^2/(2*x^7 + 2)^3"].forEach((body) => assert.ok(derivativeMatches(body, String(integralOf(body)), 0.4), body));
    // A body an earlier pass integrates keeps that text: here term by term, whose divisor keeps its value near the root.
    const sum = "x^2/(x^3 + 2/3)^2 + 1/(x^5 + 13)";
    const text = String(integralOf(sum));
    assert.ok(text.startsWith("-(1/3)*(x^3 + 2/3)^-1"), text);
    assert.equal(typeof answerBeside([-0.8735804647362989], `=LAMBDA(x, ${text})(A1)`), "number");
    const mixed = "x/((x^4 - 2)^3*(x + 1))";
    assert.ok(derivativeMatches(mixed, String(integralOf(mixed)), 0.4), mixed);
  });

  it(`differentiates a power of the binomial back to the body and agrees with INTEGRATE (seed ${baseSeed})`, () => {
    forTrials(baseSeed + 13, 30, (random) => {
      const n = pick(random, [...ODD_DEGREES, ...EVEN_DEGREES]);
      const body = `(${binomialBody(random, n, random() < 0.5 ? 1 : -1)})^${pick(random, POWERS)}`;
      const text = String(integralOf(body));
      assert.ok(!text.startsWith("#"), `seed ${baseSeed}: ${body}: ${text}`);
      assert.ok(derivativeMatches(body, text, point(random)), `seed ${baseSeed}: ${body}: F' of ${text}`);
    });
    forTrials(baseSeed + 14, 15, (random) => {
      const body = `(${binomialBody(random, pick(random, EVEN_DEGREES), 1)})^${pick(random, POWERS)}`;
      const [a, b] = [point(random), point(random)];
      assert.ok(integralMatches(body, String(integralOf(body)), a, b), `seed ${baseSeed}: ${body} on [${a}, ${b}]`);
    });
  });
});
