// INTEG.TEXT's rule for a polynomial times a non-whole power of a linear u (symbolic-integral-root.ts): exact texts,
// F' = f and F(b) − F(a) against INTEGRATE over generated bodies, and a value exactly where the body has one.
// Rerun with ROOT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { derivativeMatches, integralMatches, integralOf, valueAt } from "./symbolicIntegralChecks.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["ROOT_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 60;
const COEFFICIENTS = [1, 2, 3, -1, -2, 0.5];
const SLOPES = [1, 2, 3, -1, -2, 0.5];
const INTERCEPTS = [1, 2, 5];
const EXPONENTS = ["1/2", "1/3", "-1/2", "3/2", "2/3", "-1/3", "5/4"];
const ODD_EXPONENTS = ["1/3", "-1/3", "2/3", "5/3"];
const MOST_TERMS = 3;
// Each slope and intercept above keeps u = a·x + b above 0 at these points and on this interval.
const POINTS = [-0.2, 0.05, 0.35];
const [LOWER, UPPER] = [-0.2, 0.2];
// u = a·x − 5 stays below 0 here, where only an odd root has a value.
const [NEGATIVE_LOWER, NEGATIVE_UPPER] = [-1, 1];

const polynomial = (random: Random): string =>
  Array.from({ length: 1 + Math.floor(random() * MOST_TERMS) }, (_, k) => `(${pick(random, COEFFICIENTS)})*x^${k}`).join(" + ");

const linear = (random: Random): string => `(${pick(random, SLOPES)}*x + ${pick(random, INTERCEPTS)})`;

function rootOf(random: Random, exponents: readonly string[]): string {
  const u = linear(random);
  const exponent = pick(random, exponents);
  return exponent === "1/2" ? `SQRT${u}` : `${u}^(${exponent})`;
}

function writtenIntegral(body: string): string {
  const text = String(integralOf(body));
  assert.ok(!text.startsWith("#"), `seed ${SEED}: ${body} -> ${text}`);
  return text;
}

function assertChecks(body: string, points: readonly number[], interval: readonly [number, number]): void {
  const written = writtenIntegral(body);
  points.forEach((point) => assert.ok(derivativeMatches(body, written, point), `seed ${SEED}: ${body}: F' at ${point}`));
  assert.ok(integralMatches(body, written, interval[0], interval[1]), `seed ${SEED}: ${body}: F(b) - F(a)`);
}

describe(`INTEG.TEXT of a polynomial times a non-whole power of a linear u (seed ${SEED})`, () => {
  it("writes each power of u times the body's own root, over the exact exponent", () => {
    assert.equal(integralOf("x*SQRT(x+1)"), "2/5*((x + 1)^2*SQRT(x + 1)) - 2/3*((x + 1)*SQRT(x + 1))");
    assert.equal(integralOf("x*(x+1)^(1/3)"), "3/7*((x + 1)^2*(x + 1)^(1/3)) - 3/4*((x + 1)*(x + 1)^(1/3))");
    assert.equal(integralOf("x*(2*x-3)^(-1/2)"), "1/6*((2*x - 3)^2*(2*x - 3)^(-1/2)) + 3/2*((2*x - 3)*(2*x - 3)^(-1/2))");
    assert.equal(integralOf("SQRT(x)*x^3"), "2/9*(x^4*SQRT(x))");
  });

  it("differentiates back to the body and matches INTEGRATE over generated bodies", () => {
    forTrials(SEED, TRIALS, (random) => assertChecks(`(${polynomial(random)})*${rootOf(random, EXPONENTS)}`, POINTS, [LOWER, UPPER]));
  });

  // DERIV.TEXT writes u^(e − 1), which the engine answers #NUM! for a negative u, so only INTEGRATE checks these.
  it("keeps an odd root's negative values, as the engine gives u^e", () => {
    forTrials(SEED, TRIALS, (random) => {
      const body = `(${polynomial(random)})*(${pick(random, SLOPES)}*x - 5)^(${pick(random, ODD_EXPONENTS)})`;
      assert.ok(integralMatches(body, writtenIntegral(body), NEGATIVE_LOWER, NEGATIVE_UPPER), `seed ${SEED}: ${body}`);
    });
  });

  it("has a value exactly where the body has one", () => {
    ["x*SQRT(1-x)", "x^2*(x-1)^(-1/2)", "(x+3)*(2-x)^(3/2)"].forEach((body) => {
      const text = String(integralOf(body));
      [-1, 0.5, 1, 1.5, 3].forEach((point) =>
        assert.equal(typeof valueAt(text, point) === "number", typeof valueAt(body, point) === "number", `${body} at ${point}`),
      );
    });
  });

  it("declines two roots, a polynomial past the by-parts degree, a coefficient past 10^15 and an exponent the engine reads as whole", () => {
    ["x*SQRT(x)*SQRT(x+1)", "x^60*SQRT(x)", "x^20*SQRT(3*x+7)", "x*(x+1)^(2+(0.1+0.2-0.3)*2^30*2^24)"].forEach((body) =>
      assert.equal(integralOf(body), "#N/A", body),
    );
  });
});
