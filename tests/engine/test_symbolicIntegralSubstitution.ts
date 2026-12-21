// INTEG.TEXT's substitution rule (symbolic-integral-substitution.ts): r·f(g) = k·F(g) for a polynomial g of degree 2
// or more and r = k·g′, and r over SQRT(g) or a power of g. Its texts, the bodies it leaves #N/A, a value wherever the
// body has one, and generated bodies checked by F' = f (DERIV.TEXT) and F(b) − F(a) = INTEGRATE; sympy's values are
// in test_symbolicIntegral.ts's fixture. They print their seed (rerun with INTEG_SEED=<seed>).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue } from "./formulaAnswers.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import { baseSeed, derivativeMatches, FUNCTIONS, generatedBody, integralMatches, integralOf, point, valueAt } from "./symbolicIntegralChecks.ts";

// Read exactly as 10^14, a whole number; the engine computes 10^14 + 1, as (0.1 + 0.2 − 0.3) is 2⁻⁵⁴ there.
const ONE_UNIT_OFF = "(100000000000000+(0.1+0.2-0.3)*2^30*2^24)";
// Read exactly as 0; the engine computes 2⁻⁴⁶.
const ROUNDING_SIZED = "(0.1+0.2-0.3)*256";

describe("INTEG.TEXT's substitution rule", () => {
  it("integrates r·f(g) as k·F(g) for a polynomial g of degree 2 or more and r = k·g′, over the body's own g", () => {
    assert.equal(integralOf("x*EXP(x^2)"), "1/2*EXP(x^2)");
    assert.equal(integralOf("(2*x + 1)*COS(x^2 + x)"), "SIN(x^2 + x)");
    assert.equal(integralOf("x^2*SIN(x^3)"), "-(1/3*COS(x^3))");
    assert.equal(integralOf("EXP(x^2/3)*x"), "3/2*EXP(x^2/3)");
    assert.equal(integralOf("x*TAN(x^2)"), "-(1/2*LN(ABS(COS(x^2))))");
    assert.equal(integralOf("x*SQRT(x^2 + 1)"), "1/3*(x^2 + 1)^(3/2)");
    assert.equal(integralOf("x^2*(x^3 + 1)^(1/3)"), "1/4*((x^3 + 1)*(x^3 + 1)^(1/3))");
    assert.equal(integralOf("x*2^(x^2)"), "1/2*(2^(x^2)/LN(2))");
    assert.equal(formulaValue("=INTEG.TEXT(LAMBDA(x, y, y*x*COSH(x^2)))"), "y*(1/2*SINH(x^2))");
    assert.equal(integralOf("x*-EXP(x^2)"), "-(1/2*EXP(x^2))");
    // The product's polynomial is read with the reader's own bounds, not the by-parts degree cap.
    assert.equal(integralOf("x^51*EXP(x^52)"), "1/52*EXP(x^52)");
  });

  it("integrates r over SQRT(g), a constant power of g, or g itself, where partial fractions do not", () => {
    assert.equal(integralOf("x/SQRT(1 - x^2)"), "-SQRT(1 - x^2)");
    assert.equal(integralOf("x/(x^2 + 1)^(1/3)"), "3/4*((x^2 + 1)/(x^2 + 1)^(1/3))");
    // x^4 + 2 has no rational factor, so partial fractions decline it.
    assert.equal(integralOf("x^3/(x^4 + 2)"), "1/4*LN(ABS(x^4 + 2))");
    assert.equal(integralOf("x^3*(x^4 + 2)^-2"), "-(1/4)*(x^4 + 2)^-1");
    // A powered divisor whose base does not fit is tried whole, as g with e = 1.
    assert.equal(integralOf("x^3*(x^4 + 2)/(x^4 + 2)^2"), "1/8*LN(ABS((x^4 + 2)^2))");
    assert.equal(integralOf("x^3*(x^4 + 2)/POWER(x^4 + 2, 2)"), "1/8*LN(ABS(POWER(x^4 + 2, 2)))");
    assert.equal(integralOf("x^30/(x^31 + 2)"), "1/31*LN(ABS(x^31 + 2))");
    // Every other rule is tried on the whole body first, an outer product's retry with its constant included, and a
    // part they integrate keeps that text in a sum the rule completes.
    const retried = (divisor: string): string => `0.5*((600000000000000*x + 0)*${divisor})`;
    const bodies = ["((x^2 + 1)/2)^-1", "POWER((x^2 + 1)/2, -1)"].flatMap((divisor) => [
      [retried(divisor), "300000000000000*LN(x^2 + 1)"],
      [`${retried(divisor)} + x*EXP(x^2)`, "300000000000000*LN(x^2 + 1) + 1/2*EXP(x^2)"],
      [`${retried(divisor)} - x*EXP(x^2)`, "300000000000000*LN(x^2 + 1) - 1/2*EXP(x^2)"],
    ]);
    bodies.forEach(([body = "", text]) =>
      ["x", "x, abs"].forEach((parameters) => assert.equal(formulaValue(`=INTEG.TEXT(LAMBDA(${parameters}, ${body}))`), text, `${parameters}: ${body}`)),
    );
    // A ratio partial fractions split keeps its text.
    assert.equal(integralOf("x/(x^2 + 1)"), "1/2*LN(x^2 + 1)");
  });
});

describe("INTEG.TEXT's substitution rule, read against the engine", () => {
  it("keeps the logarithm where e + 1 is exactly 0 and the engine has a rounding-sized number, and an exponent near −1 it reads alike", () => {
    [`(x + 1)^(-1 + ${ROUNDING_SIZED})`, `x^3/(x^4 + 2)^(1 + ${ROUNDING_SIZED})`].forEach((body) => {
      const text = String(integralOf(body));
      assert.ok(text.startsWith("LN(") || text.startsWith("1/4*LN("), `${body}: ${text}`);
      [0.5, 1.5, 3].forEach((at) => assert.ok(derivativeMatches(body, text, at), `${body}: F' of ${text} at ${at}`));
    });
    assert.equal(integralOf("(x + 1)^-0.9999"), "10000*((x + 1)*(x + 1)^-0.9999)");
    // The engine's exponent is just below 50, not whole, so the compact text stands rather than an expansion.
    assert.equal(integralOf("(x - 1)^(50.3 - 0.2 - 0.1)"), "1/51*(x - 1)^51");
    assert.equal(integralOf("POWER(x - 1, 50.3 - 0.2 - 0.1)"), "1/51*(x - 1)^51");
  });

  it("has a value wherever the body does, g crossing 0 included", () => {
    ["x*SQRT(x^2 - 1)", "x/SQRT(2 - x^2)", "x*(x^2 - 1)^(1/3)", "x/(x^2 - 2)^(1/3)", "x^3/(x^4 - 2)", "x*(x^2 - 1)^(2/3)"].forEach((body) => {
      const text = String(integralOf(body));
      assert.ok(!text.startsWith("#"), `${body}: ${text}`);
      [-3, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 3].forEach((at) =>
        assert.ok(typeof valueAt(body, at) !== "number" || typeof valueAt(text, at) === "number", `${body}: ${text} at ${at}`),
      );
    });
  });
});

describe("the bodies outside INTEG.TEXT's substitution rule", () => {
  it("answers #N/A where r is no constant times g′, f is outside the table, or k is past 10^15", () => {
    [
      "x*EXP(x^2)*x",
      "x^2*EXP(x^2)",
      "(x^2 + 1)*EXP(x^3)",
      "x*EXP(x^2)*EXP(x)",
      "x*EXP(x^2)*SQRT(x^2 + 1)",
      "x*SIN(x^2)^2",
      "x*SEC(x^2)^2",
      "x*LN(x^2 + 1)",
      "x/EXP(x^2)",
      "x/(x^4 + 1)",
      "(x - x)*EXP(x^2)",
      "x*EXP(y*x^2)",
      "x*EXP(x^2 + SIGN(x))",
      "x/(x^2 + 1)^x",
      "x*EXP(1000000000000000*x^2)",
      "COS(x)*EXP(SIN(x))",
      // k = 1/1200000000000000 is past 10^15, though 2k would be written.
      "x/SQRT(600000000000000*x^2)",
      // The engine computes these exponents as −1 and 1, though they read just off them: 1/(e + 1) would magnify that.
      "x*(x^2 + 1)^(-1 + 1/2^46 - (0.1 + 0.2 - 0.3)*256)",
      "x/(x^2 + 1)^(1 - 1/2^46 + (0.1 + 0.2 - 0.3)*256)",
      "(x + 1)^(-1 + 1/2^46 - (0.1 + 0.2 - 0.3)*256)",
      // A whole exponent read one unit off the engine's would flip a negative base's sign.
      `x*(x^2 - 2)^-${ONE_UNIT_OFF}`,
      `x/(x^2 - 2)^${ONE_UNIT_OFF}`,
      `(x - 2)^-${ONE_UNIT_OFF}`,
      // e + 1 is 10^-7 exactly, and off by more than the slope's tolerance as the engine computes it.
      "x*(x^2 + 1)^(-1 + 1/10000000)",
      "x/(x^2 + 1)^(1 - 1/10000000)",
      "(x + 1)^(-1 + 1/10000000)",
    ].forEach((body) => assert.equal(formulaValue(`=INTEG.TEXT(LAMBDA(x, y, ${body}))`), "#N/A", body));
  });
});

// g = a·x² + b·x + c beside its derivative r, with c > 0 and b = 0 where f needs g > 0.
const QUADRATIC_LEADS = [0.5, -0.5, 0.25, 1];
interface Inner {
  g: string;
  slope: string;
}
const someInner = (random: Random, positive: boolean): Inner => {
  const a = positive ? pick(random, [0.5, 0.25, 1]) : pick(random, QUADRATIC_LEADS);
  const b = positive ? 0 : pick(random, [0, 1, -0.5]);
  const c = positive ? pick(random, [1, 2, 0.5]) : pick(random, [0, 1, -2]);
  return { g: `${a}*x^2 + ${b}*x + ${c}`, slope: `(${2 * a}*x + ${b})` };
};
const either = (random: Random, r: string, f: string): string => (random() < 0.5 ? `${r}*${f}` : `${f}*${r}`);

const SUBSTITUTION_SHAPES: readonly ((random: Random) => string)[] = [
  (random) => {
    const { g, slope } = someInner(random, false);
    return either(random, slope, `${pick(random, [...FUNCTIONS, "TANH"])}(${g})`);
  },
  (random) => {
    const { g, slope } = someInner(random, true);
    return either(random, slope, pick(random, [`SQRT(${g})`, `(${g})^${pick(random, [0.5, -0.5, 1.5, -1.5, "(1/3)"])}`]));
  },
  (random) => {
    const { g, slope } = someInner(random, true);
    return `${slope}/${pick(random, [`SQRT(${g})`, `(${g})^${pick(random, [0.5, 1.5, "(2/3)"])}`])}`;
  },
  (random) => {
    const { g, slope } = someInner(random, false);
    return either(random, slope, `${pick(random, [2, 3, 0.5])}^(${g})`);
  },
  // No rational factor (Eisenstein's criterion), so only the substitution rule takes it.
  (random) => `x^3/(x^4 + ${pick(random, [2, 3, 5])})`,
];

describe(`generated substitution bodies (seed ${baseSeed}; rerun with INTEG_SEED=${baseSeed})`, () => {
  it("r·f(g) and r over a power of g: always integrated, with F' = f and F(b) − F(a) = INTEGRATE", () => {
    forTrials(baseSeed + 9, 60, (random) => {
      const body = generatedBody(random, SUBSTITUTION_SHAPES);
      const text = integralOf(body);
      assert.ok(typeof text === "string" && !text.startsWith("#"), `seed ${baseSeed}: ${body}: ${String(text)}`);
      const [a, b] = [point(random), point(random)];
      assert.ok(derivativeMatches(body, text, a), `seed ${baseSeed}: ${body}: F' of ${text} at ${a}`);
      assert.ok(integralMatches(body, text, a, b), `seed ${baseSeed}: ${body}: ${text} on [${a}, ${b}]`);
    });
  });
});
