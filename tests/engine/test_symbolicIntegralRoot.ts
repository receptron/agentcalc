// INTEG.TEXT's rule for a polynomial times a non-whole power of a linear u (symbolic-integral-root.ts): exact texts,
// F' = f and F(b) − F(a) against INTEGRATE over generated bodies, and a value exactly where the body has one.
// Rerun with ROOT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue } from "./formulaAnswers.ts";
import { closeTo, derivativeMatches, difference, integralOf, valueAt } from "./symbolicIntegralChecks.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["ROOT_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 60;
const COEFFICIENTS = [1, 2, 3, -1, -2, 0.5];
const SLOPES = [1, 2, 3, -1, -2, 0.5];
const INTERCEPTS = [1, 2, 5];
const EXPONENTS = ["1/2", "1/3", "-1/2", "3/2", "2/3", "-1/3", "5/4"];
// The engine gives u^e for a negative u only when e is the reciprocal of an odd integer.
const ODD_RECIPROCALS = ["1/3", "-1/3"];
const EVEN_NUMERATORS = ["2/3", "5/3", "1/2", "-1/2"];
// Each slope and intercept above keeps u = a·x + b above 0 at these points and on this interval.
const POINTS = [-0.2, 0.05, 0.35];
const [LOWER, UPPER] = [-0.2, 0.2];
// u = a·x − 5 stays below 0 here.
const NEGATIVE: readonly [number, number] = [-1, 1];
// INTEGRATE's own default tolerance is 1.49E-8.
const QUADRATURE_AGREEMENT = 1e-7;

const polynomial = (random: Random): string =>
  [`(${pick(random, COEFFICIENTS)})`, `(${pick(random, COEFFICIENTS)})*x`, `(${pick(random, COEFFICIENTS)})*x^2`]
    .slice(0, 2 + Math.floor(random() * 2))
    .join(" + ");

const linear = (random: Random): string => `(${pick(random, SLOPES)}*x + ${pick(random, INTERCEPTS)})`;

function rootOf(random: Random): string {
  const u = linear(random);
  const exponent = pick(random, EXPONENTS);
  return exponent === "1/2" ? `SQRT${u}` : `${u}^(${exponent})`;
}

function writtenIntegral(body: string): string {
  const text = String(integralOf(body));
  assert.ok(!text.startsWith("#"), `seed ${SEED}: ${body} -> ${text}`);
  return text;
}

function assertIntegrates(body: string, text: string, [a, b]: readonly [number, number]): void {
  const expected = formulaValue(`=INTEGRATE(LAMBDA(x, ${body}), ${a}, ${b})`);
  assert.equal(typeof expected, "number", `seed ${SEED}: INTEGRATE of ${body}`);
  assert.ok(closeTo(difference(text, a, b), Number(expected), QUADRATURE_AGREEMENT), `seed ${SEED}: ${body}: F(b) - F(a)`);
}

function assertDifferentiates(body: string, text: string): void {
  POINTS.forEach((point) => {
    assert.equal(typeof valueAt(body, point), "number", `seed ${SEED}: ${body} at ${point}`);
    assert.ok(derivativeMatches(body, text, point), `seed ${SEED}: ${body}: F' at ${point}`);
  });
}

describe(`INTEG.TEXT of a polynomial times a non-whole power of a linear u (seed ${SEED})`, () => {
  it("writes each power of u times the body's own root, over the exact exponent", () => {
    assert.equal(integralOf("x*SQRT(x+1)"), "2/5*((x + 1)^2*SQRT(x + 1)) - 2/3*((x + 1)*SQRT(x + 1))");
    assert.equal(integralOf("x*(x+1)^(1/3)"), "3/7*((x + 1)^2*(x + 1)^(1/3)) - 3/4*((x + 1)*(x + 1)^(1/3))");
    assert.equal(integralOf("x*(2*x-3)^(-1/2)"), "1/6*((2*x - 3)^2*(2*x - 3)^(-1/2)) + 3/2*((2*x - 3)*(2*x - 3)^(-1/2))");
    assert.equal(integralOf("SQRT(x)*x"), "2/5*(x^2*SQRT(x))");
    assert.equal(integralOf("SQRT(x)*x^3"), "2/9*(x^4*SQRT(x))");
  });

  it("reads POWER(u, e) as u^e and writes the body's own POWER", () => {
    const text = writtenIntegral("x*POWER(x+1,1/3)");
    assert.ok(text.includes("POWER(x + 1, 1/3)"), text);
    assert.equal(valueAt(text, 2), valueAt(String(integralOf("x*(x+1)^(1/3)")), 2));
  });

  it("differentiates back to the body and matches INTEGRATE over generated bodies", () => {
    forTrials(SEED, TRIALS, (random) => {
      const body = `(${polynomial(random)})*${rootOf(random)}`;
      const text = writtenIntegral(body);
      assertDifferentiates(body, text);
      assertIntegrates(body, text, [LOWER, UPPER]);
    });
  });

  // DERIV.TEXT writes u^(e − 1), which the engine answers #NUM! for a negative u, so only INTEGRATE checks these.
  it("keeps an odd root's values for a negative u, and has none where the body has none", () => {
    forTrials(SEED, TRIALS, (random) => {
      const u = `(${pick(random, SLOPES)}*x - 5)`;
      const odd = `(${polynomial(random)})*${u}^(${pick(random, ODD_RECIPROCALS)})`;
      assertIntegrates(odd, writtenIntegral(odd), NEGATIVE);
      const even = `(${polynomial(random)})*${u}^(${pick(random, EVEN_NUMERATORS)})`;
      const text = writtenIntegral(even);
      NEGATIVE.forEach((point) => assert.equal(typeof valueAt(text, point), typeof valueAt(even, point), `${even} at ${point}`));
    });
  });

  it("has a value exactly where the body has one", () => {
    ["x*SQRT(1-x)", "x^2*(x-1)^(-1/2)", "(x+3)*(2-x)^(3/2)"].forEach((body) => {
      const text = writtenIntegral(body);
      [-1, 0.5, 1, 1.5, 3].forEach((point) =>
        assert.equal(typeof valueAt(text, point) === "number", typeof valueAt(body, point) === "number", `${body} at ${point}`),
      );
    });
  });

  // x*x^(-2+1/10^9): the evaluated exponent is not whole, but its raised exponent disagrees with the exact one.
  it("declines two roots, a polynomial past the by-parts degree, x or a coefficient in u past 10^15, and an exponent the engine computes as whole", () => {
    [
      "x*SQRT(x)*SQRT(x+1)",
      "x^60*SQRT(x)",
      "x^20*SQRT(3*x+7)",
      "(600000000000000*x+1)*SQRT(x/2)",
      "(x/100)*SQRT(0.1*x+100000000000000)",
      "(x/100)*POWER(0.1*x+100000000000000,1/2)",
      "x*(x+1)^(2+(0.1+0.2-0.3)*2^30*2^24)",
      "(107*x^16+0)*x^(-1+1/2^49-(0.1+0.2-0.3)*32)",
      "x*x^(-2+1/2^46-(0.1+0.2-0.3)*256)",
      "x*x^(-2+1/10^9)",
    ].forEach((body) => assert.equal(integralOf(body), "#N/A", body));
  });
});
