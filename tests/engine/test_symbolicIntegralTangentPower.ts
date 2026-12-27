// INTEG.TEXT's rule for whole powers from 3 of TAN, COT, SEC, CSC and TANH of a linear u, by the reduction formulas
// (tangent-power-math.ts). sympy's answers are in test_symbolicIntegral.ts's reference suite; here the text's shape,
// the bodies left at #N/A, and generated bodies: F' = f by DERIV.TEXT and F(b) − F(a) against INTEGRATE on a branch,
// and on any branch the text has a value wherever the body does. Rerun with INTEG_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import { baseSeed, derivativeMatches, expectGeneratedIntegral, integralMatches, integralOf, SMALL, valueAt } from "./symbolicIntegralChecks.ts";

describe("INTEG.TEXT's rule for powers of TAN, COT, SEC, CSC and TANH", () => {
  it("reduces the power two at a time down to x or the first power's logarithm, over the body's own u", () => {
    assert.equal(integralOf("TAN(x)^3"), "1/2*TAN(x)^2 + LN(ABS(COS(x)))");
    assert.equal(integralOf("TAN(x)^4"), "1/3*TAN(x)^3 - TAN(x) + x");
    assert.equal(integralOf("COT(2*x)^3"), "-(1/4*COT(2*x)^2) - 1/2*LN(ABS(SIN(2*x)))");
    assert.equal(integralOf("SEC(x)^3"), "1/2*(SEC(x)*TAN(x)) + 1/2*LN(ABS(TAN(x/2 + PI()/4)))");
    assert.equal(integralOf("SEC(x)^4"), "1/3*(SEC(x)^2*TAN(x)) + 2/3*TAN(x)");
    assert.equal(integralOf("CSC(x)^3"), "-(1/2*(CSC(x)*COT(x))) + 1/2*LN(ABS(TAN(x/2)))");
    assert.equal(integralOf("TANH(x/2)^4"), "-(2/3*TANH(x/2)^3) - 2*TANH(x/2) + x");
    assert.equal(integralOf("POWER(TAN(x), 5)"), "1/4*TAN(x)^4 - 1/2*TAN(x)^2 - LN(ABS(COS(x)))");
    // The square keeps its own rule's text.
    assert.equal(integralOf("TAN(x)^2"), "TAN(x) - x");
  });

  it("answers #N/A past the cap, for a power that is not whole from 3, a polynomial factor or a u that is not linear", () => {
    ["SEC(x)^13", "TAN(x)^-3", "TAN(x)^2.5", "TAN(x)^x", "x*TAN(x)^3", "TAN(x^2)^3", "TAN(0*x + 1)^3", "TAN(x)^3*SEC(x)"].forEach((body) =>
      assert.equal(integralOf(body), "#N/A", body),
    );
  });

  it("integrates the cap's own power, one below the first #N/A", () => {
    const text = integralOf("SEC(x)^12");
    assert.equal(typeof text, "string");
    assert.ok(derivativeMatches("SEC(x)^12", String(text), 0.7), String(text));
  });
});

// INTEGRATE over [2.82, −2.09] misses this body's integral past the check's agreement (scipy's quad does too), where its halves do not.
const QUAD_MISSED_BODY = "(1.5)*TANH(1.5*x + 0.5)^6";
const QUAD_MISSED_ENDS: readonly [number, number] = [2.82, -2.09];
// A slip the size of quad's miss, which the check must still catch.
const QUAD_MISS_SIZED_SLIP = "1E-4*x";
// An odd body whose integral over [−3.89, 3.89] is 0, where INTEGRATE summed over four pieces rounds to this slip's value.
const CANCELLING_BODY = "(2)*SINH((3*x + 3)/2)^4 + (-2)*SINH((3*x + -3)/2)^4";
const CANCELLING_END = 3.89;
const CANCELLING_SLIP = "0.00001*x";

describe("the check of F(b) − F(a) against INTEGRATE", () => {
  it("passes the right text where INTEGRATE over the whole interval misses, and fails a text off by as much", () => {
    const text = String(integralOf(QUAD_MISSED_BODY));
    assert.ok(integralMatches(QUAD_MISSED_BODY, text, ...QUAD_MISSED_ENDS), text);
    assert.ok(!integralMatches(QUAD_MISSED_BODY, `${text} + ${QUAD_MISS_SIZED_SLIP}`, ...QUAD_MISSED_ENDS), text);
  });

  it("fails a slipped text that one count of pieces rounds alike to", () => {
    const text = `${String(integralOf(CANCELLING_BODY))} + ${CANCELLING_SLIP}`;
    assert.ok(!integralMatches(CANCELLING_BODY, text, -CANCELLING_END, CANCELLING_END), text);
  });
});

// TAN, COT, SEC or CSC whose u stays on one branch, between two poles, for every point in [−4, 4]; or TANH of any linear u.
const POWERED_CALLS: readonly ((random: Random) => string)[] = [
  (random) => `${pick(random, ["TAN", "SEC"])}(${pick(random, [0.25, -0.25])}*x + ${pick(random, [0, 0.25, -0.25])})`,
  (random) => `${pick(random, ["COT", "CSC"])}(${pick(random, [0.125, -0.125])}*x + ${pick(random, [1, 1.5, 2])})`,
  (random) => `TANH(${pick(random, SMALL)}*x + ${pick(random, SMALL)})`,
];
const POWERS = [3, 4, 5, 6, 7];
const powered = (random: Random): string => `${pick(random, POWERED_CALLS)(random)}^${pick(random, POWERS)}`;

// Any branch: the text must have a value wherever the body does, poles crossed.
const WIDE_RANGE = 50;
const linear = (random: Random): string => `(${pick(random, SMALL)}*x + ${pick(random, SMALL)})`;

describe(`generated powers of TAN, COT, SEC, CSC and TANH (seed ${baseSeed}; rerun with INTEG_SEED=${baseSeed})`, () => {
  it("on a branch: always integrated, with F' = f and F(b) − F(a) = INTEGRATE", () => {
    forTrials(baseSeed + 8, 60, (random) => expectGeneratedIntegral(random, [powered]));
  });

  it("on any branch: the text has a value wherever the body does, and F' = f there", () => {
    forTrials(baseSeed + 9, 60, (random) => {
      const body = `${pick(random, ["TAN", "COT", "SEC", "CSC", "TANH"])}(${linear(random)})^${pick(random, POWERS)}`;
      const text = integralOf(body);
      assert.ok(typeof text === "string" && !text.startsWith("#"), `seed ${baseSeed}: ${body}: ${String(text)}`);
      const at = Math.round((random() * 2 - 1) * WIDE_RANGE * 100) / 100;
      assert.ok(typeof valueAt(body, at) !== "number" || typeof valueAt(text, at) === "number", `seed ${baseSeed}: ${body}: ${text} at ${at}`);
      assert.ok(derivativeMatches(body, text, at), `seed ${baseSeed}: ${body}: F' of ${text} at ${at}`);
    });
  });
});
