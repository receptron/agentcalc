// INTEG.TEXT's rule for powers and products of SINH and COSH of linear angles, alone or times a polynomial, by the
// product-to-sum formulas (trig-product-math.ts). sympy's answers are in test_symbolicIntegral.ts's reference suite;
// here the text's shape, the bodies left at #N/A, and generated bodies (F' = f by DERIV.TEXT, F(b) − F(a) against
// INTEGRATE). Rerun with INTEG_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import { baseSeed, expectGeneratedIntegral, integralOf, SMALL, valueAt } from "./symbolicIntegralChecks.ts";

describe("INTEG.TEXT's rule for powers and products of SINH and COSH", () => {
  it("expands the product into SINH and COSH of exact angles and integrates term by term", () => {
    assert.equal(integralOf("SINH(x)^2"), "-(1/2*x) + 1/4*SINH(2*x)");
    assert.equal(integralOf("COSH(x)^2"), "1/2*x + 1/4*SINH(2*x)");
    assert.equal(integralOf("SINH(x)*COSH(x)"), "1/4*COSH(2*x)");
    assert.equal(integralOf("SINH(2*x)*SINH(3*x)"), "-(1/2*SINH(x)) + 1/10*SINH(5*x)");
    // Angles that cancel to a constant leave a constant times x.
    assert.equal(integralOf("COSH(x)*COSH(x+1)"), "1/2*COSH(1)*x + 1/4*SINH(2*x + 1)");
    assert.equal(integralOf("x*SINH(x)^2"), "-(1/4*x^2) + (1/4*x*SINH(2*x) - 1/8*COSH(2*x))");
    // A lone SINH or COSH, or one times a polynomial, keeps the core table's text.
    assert.equal(integralOf("SINH(x)"), "COSH(x)");
    assert.equal(integralOf("x*COSH(x)"), "x*SINH(x) - COSH(x)");
    // Written to the power 1 beside a polynomial, which the parts rule does not read, it is expanded; so for SIN and COS.
    assert.equal(integralOf("x*SINH(x)^1"), "x*COSH(x) - SINH(x)");
    assert.equal(integralOf("x*POWER(COSH(x), 1)"), "x*SINH(x) - COSH(x)");
    assert.equal(integralOf("x*SIN(x)^1"), "-(x*COS(x)) + SIN(x)");
  });

  it("answers #N/A for a circular factor beside a hyperbolic one, a power that is not whole from 1, past the cap or an overflowing constant", () => {
    [
      "SIN(x)*SINH(x)",
      "COSH(x)^2*COS(x)",
      "SINH(x)^-1",
      "SINH(x)^0.5",
      "COSH(x)^x",
      "COSH(x)^13",
      "SINH(x^2)*COSH(x)",
      "LN(x)*SINH(x)^2",
      "EXP(x)*SINH(x)*COSH(x)",
      // COSH(800) overflows, so the text would be #NUM! at every x, as the body is.
      "COSH(x)*COSH(x + 800)",
      "x*SINH(x - 400)*SINH(x + 400)",
      // SINH(800) overflows too: the odd constant from SINH(A)·COSH(B), alone and times a polynomial.
      "SINH(x)*COSH(x + 800)",
      "x*SINH(x)*COSH(x + 800)",
    ].forEach((body) => assert.equal(integralOf(body), "#N/A", body));
  });

  it("leaves the double range where the body does near its own overflow, as an expanded step can", () => {
    const text = String(integralOf("SINH(x)^2"));
    assert.equal(typeof valueAt("SINH(x)^2", 355.5), "number");
    assert.equal(valueAt(text, 355.5), "#NUM!");
  });
});

const linear = (random: Random): string => `(${pick(random, SMALL)}*x + ${pick(random, SMALL)})`;
const polynomial = (random: Random): string => `(${pick(random, SMALL)}*x^${pick(random, [1, 2])} + ${pick(random, SMALL)})`;
const wave = (random: Random): string => `${pick(random, ["SINH", "COSH"])}(${linear(random)}/2)`;

const HYPERBOLIC_SHAPES: readonly ((random: Random) => string)[] = [
  (random) => `${wave(random)}^${pick(random, [2, 3, 4])}`,
  (random) => `${wave(random)}*${wave(random)}`,
  (random) => `${wave(random)}^2*${wave(random)}`,
  (random) => `${polynomial(random)}*${wave(random)}^2`,
  (random) => `${wave(random)}*${polynomial(random)}*${wave(random)}`,
];

describe(`generated SINH and COSH products (seed ${baseSeed}; rerun with INTEG_SEED=${baseSeed})`, () => {
  it("always integrated, with F' = f and F(b) − F(a) = INTEGRATE", () => {
    forTrials(baseSeed + 7, 60, (random) => expectGeneratedIntegral(random, HYPERBOLIC_SHAPES));
  });
});
