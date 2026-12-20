// The incomplete beta past its turning point with a small second shape (#239): the answer stays small there, and
// 1 − (the upper part) cancelled, so it is taken from ln I_(1−x)(b, a) / b formed part by part instead.
// Reference answers come from mpmath (tests/tools/generate_beta_small_shape_reference.py) and from closed forms.
// Generated cases print their seed; rerun one with BETA_SMALL_SHAPE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { closeTo } from "./closeness.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import {
  inversePowerRiseOverB,
  logGammaOnePlusOverB,
  logGammaRiseOverB,
  smallShapePastTurn,
  takesSmallShapePastTurn,
} from "../../src/engine/functions/small-shape-past-turn-math.ts";
import { regularizedBetaFromLogs, stirlingCorrectionRiseOverB } from "../../src/engine/functions/special-functions.ts";

// The parts of ln I_(1−x)(b, a) / b each keep a few ulps of |ln(1 − x)| and ln a, against an answer near b.
const REFERENCE_TOLERANCE = 2e-13;
const FORMULA_TOLERANCE = 1e-14;
const TRIALS = 400;
const LOG10_SHAPE_FROM = -12;
// Second shapes from the smallest double up to where b·ln(1 − x) is still subnormal or nearly so.
const LOG10_SUBNORMAL_FROM = -323;
const LOG10_SUBNORMAL_TO = -300;
// A subnormal answer rounds to a multiple of the smallest double; the expected one is rounded once too.
const SUBNORMAL_ROOM = 2 * Number.MIN_VALUE;
// The scale a t-distribution tail passes.
const HALF = 0.5;
const SMALL_SHAPE = 0.25;
// 1 − x from half the turning point's to twice it, so both sides of the turn are drawn.
const FRACTION_FROM = 0.5;
const FRACTION_TO = 2;
const EULER_GAMMA = 0.5772156649015329;
const STIRLING_RISE_TOLERANCE = 1e-12;
// A subnormal near 2e-310 keeps about 14 digits.
const SUBNORMAL_RELATIVE_TOLERANCE = 1e-12;
// A low part this size moves the answer far past its rounding; that rounding, over the step, bounds the slope's error.
const LOW_STEP = 1e-6;
const SLOPE_TOLERANCE = 1e-5;
// Equal tiny shapes leave the CDF within ulps of ½ over most of (0, 1); the inverse at ½ must stay near the middle.
const MEDIAN_ROOM = 1e-12;

interface SmallShapeCase {
  logX: number;
  logComplement: number;
  a: number;
  b: number;
  expected: number;
}

const isSmallShapeCase = (value: unknown): value is SmallShapeCase =>
  typeof value === "object" && value !== null && ["logX", "logComplement", "a", "b", "expected"].every((key) => typeof Reflect.get(value, key) === "number");

const answer = (a: number, b: number, complement: number): number => regularizedBetaFromLogs(Math.log1p(-complement), Math.log(complement), a, b);
const riseOverB = (a: number, b: number): number => logGammaRiseOverB(a, b, stirlingCorrectionRiseOverB);

describe("ln Γ(1 + b) / b and (ln Γ(a + b) − ln Γ(a)) / b", () => {
  it("is ln Γ(1 + b) / b by mpmath, and −γ at b = 0", () => {
    closeTo(0.25 * logGammaOnePlusOverB(0.25), -0.09827183642181316, FORMULA_TOLERANCE, "b = 1/4");
    closeTo(1e-10 * logGammaOnePlusOverB(1e-10), -5.7721566481928616e-11, FORMULA_TOLERANCE, "b = 1e-10");
    closeTo(logGammaOnePlusOverB(0), -EULER_GAMMA, FORMULA_TOLERANCE, "b = 0");
  });

  it("is the rise of ln Γ over b: ln a at b = 1, −ln √π from ½ to 1, ψ(a) at b = 0, and mpmath's", () => {
    closeTo(riseOverB(3.7, 1), Math.log(3.7), FORMULA_TOLERANCE, "a = 3.7, b = 1");
    closeTo(0.5 * riseOverB(0.5, 0.5), -0.5 * Math.log(Math.PI), FORMULA_TOLERANCE, "a = b = 1/2");
    closeTo(0.5 * riseOverB(13, 0.5), 1.272861660582815, FORMULA_TOLERANCE, "a = 13, b = 1/2");
    closeTo(1e-9 * riseOverB(1e15, 1e-9), 3.4538776394910686e-8, FORMULA_TOLERANCE, "a = 1e15, b = 1e-9");
    closeTo(riseOverB(1, 1e-10), logGammaOnePlusOverB(1e-10), FORMULA_TOLERANCE, "a = 1 against ln Γ(1 + b)");
    closeTo(riseOverB(3.7, 0), 1.1671535393615113, FORMULA_TOLERANCE, "ψ(3.7)");
  });

  it("stays finite for the smallest first shape, and keeps a subnormal b", () => {
    closeTo(0.25 * riseOverB(Number.MIN_VALUE, 0.25), -743.1520493966832, FORMULA_TOLERANCE, "a = the smallest double");
    closeTo(riseOverB(3.7, Number.MIN_VALUE), 1.1671535393615113, FORMULA_TOLERANCE, "b = the smallest double");
    // ln Γ(2a) − ln Γ(a) = −ln 2 + O(a): a difference of the two logarithms near −63 would keep only an ulp of them.
    closeTo(3.2e-28 * riseOverB(3.2e-28, 3.2e-28), -Math.LN2, 2 * Number.EPSILON, "a = b = 3.2e-28");
  });

  it("keeps the rise of Stirling's remainder over b, its derivative where b vanishes", () => {
    closeTo(stirlingCorrectionRiseOverB(10, 0), -0.0008325039273245763, FORMULA_TOLERANCE, "x = 10, b = 0");
    // At b = 1e-12 the rise over b moves from the derivative by b/2 times the second derivative, about 1e-13 of it.
    closeTo(stirlingCorrectionRiseOverB(10, 1e-12), -0.0008325039273245763, STIRLING_RISE_TOLERANCE, "x = 10, b = 1e-12");
    closeTo(inversePowerRiseOverB(1, 10, 1e-200), -0.01, FORMULA_TOLERANCE, "1/x, a ratio far below a double's digits");
    closeTo(inversePowerRiseOverB(1, 10, 2), (1 / 12 - 1 / 10) / 2, FORMULA_TOLERANCE, "1/x, b = 2");
    // −1/(12 x²), subnormal: x² itself is past the largest double.
    closeTo(stirlingCorrectionRiseOverB(2e154, 0.25), -2.0833333333333e-310, SUBNORMAL_RELATIVE_TOLERANCE, "x = 2e154");
  });
});

describe("takesSmallShapePastTurn", () => {
  it("takes a small b past the turning point, 1 − x within the span", () => {
    assert.equal(takesSmallShapePastTurn(1e-5, 1e4, 1e-3, false), true);
    assert.equal(takesSmallShapePastTurn(0.4, 1, SMALL_SHAPE, false), true);
    assert.equal(takesSmallShapePastTurn(0.5, 0.01, 1e-9, false), true);
    assert.equal(takesSmallShapePastTurn(0.25, 5, 1e-3, false), true);
    assert.equal(takesSmallShapePastTurn(0.4, 1e-3, 1e-3, false), true);
  });

  it("leaves below the turn, a larger b, a zero b, a tinier a, 1 − x past the span or ½, and NaN", () => {
    assert.equal(takesSmallShapePastTurn(1e-5, 1e4, 1e-3, true), false);
    assert.equal(takesSmallShapePastTurn(1e-5, 1e4, 0.26, false), false);
    assert.equal(takesSmallShapePastTurn(1e-5, 1e4, 0, false), false);
    assert.equal(takesSmallShapePastTurn(0.4, 9.9e-4, 1e-3, false), false);
    assert.equal(takesSmallShapePastTurn(1.26e-4, 1e4, 1e-3, false), false);
    assert.equal(takesSmallShapePastTurn(0.51, 0.01, 1e-9, false), false);
    assert.equal(takesSmallShapePastTurn(Number.NaN, 1e4, 1e-3, false), false);
    assert.equal(takesSmallShapePastTurn(1e-5, Number.NaN, 1e-3, false), false);
    assert.equal(takesSmallShapePastTurn(1e-5, 1e4, Number.NaN, false), false);
  });

  it("is I_x(1, b) = 1 − (1 − x)^b on its own", () => {
    const y = 0.3;
    closeTo(smallShapePastTurn(y, Math.log(y), 1, 1e-6, stirlingCorrectionRiseOverB), -Math.expm1(1e-6 * Math.log(y)), FORMULA_TOLERANCE, "a = 1");
  });
});

describe("past the turning point with a small second shape (fixtures/beta-small-shape-reference.json)", () => {
  it("matches mpmath", () => {
    referenceCases("beta-small-shape-reference.json", isSmallShapeCase).forEach(({ logX, logComplement, a, b, expected }) =>
      closeTo(regularizedBetaFromLogs(logX, logComplement, a, b), expected, REFERENCE_TOLERANCE, `I(ln x = ${logX}; ${a}, ${b})`),
    );
  });

  it("matches mpmath with M and b·M taken as pairs, as a caller keeping ln(1 − x)'s low part gets them", () => {
    referenceCases("beta-small-shape-reference.json", isSmallShapeCase).forEach(({ logX, logComplement, a, b, expected }) =>
      closeTo(regularizedBetaFromLogs(logX, logComplement, a, b, 1, 0), expected, REFERENCE_TOLERANCE, `paired I(ln x = ${logX}; ${a}, ${b})`),
    );
  });

  it("moves the paired answer by −b·(1 − I) per unit of ln(1 − x)'s low part, and keeps it NaN for a NaN one", () => {
    const [y, a, b] = [1e-200, 0.5, 0.01];
    const at = (low: number): number => smallShapePastTurn(y, Math.log(y), a, b, stirlingCorrectionRiseOverB, { logYLow: low });
    closeTo((at(LOW_STEP) - at(-LOW_STEP)) / (2 * LOW_STEP), -b * (1 - at(0)), SLOPE_TOLERANCE, "slope in the low part");
    assert.ok(Number.isNaN(at(Number.NaN)));
  });

  it("keeps an ln(1 − x) near the largest double finite in the paired route, as in the plain one", () => {
    assert.equal(regularizedBetaFromLogs(0, -1e308, HALF, 1e-310, 1, 0), regularizedBetaFromLogs(0, -1e308, HALF, 1e-310));
  });

  it("answers the issue's example, off by much more before", () => {
    const x = 0.999907405463143;
    closeTo(regularizedBetaFromLogs(Math.log(x), Math.log1p(-x), 10798, 0.000021), 4.608430331686701e-6, REFERENCE_TOLERANCE, "issue example");
  });

  it("keeps a first shape near the largest double and a subnormal second shape (mpmath, closed forms)", () => {
    closeTo(regularizedBetaFromLogs(-9.9e-308, Math.log(9.9e-308), 1e307, 3e-17), 6.692994773705317e-18, REFERENCE_TOLERANCE, "a = 1e307");
    assert.equal(regularizedBetaFromLogs(Math.log(0.7525), Math.log1p(-0.7525), 2, Number.MIN_VALUE), Number.MIN_VALUE);
    assert.equal(regularizedBetaFromLogs(Math.log(0.75), Math.log1p(-0.75), 1, 1.5e-323), 2e-323);
  });

  it("halves a subnormal answer before rounding it, not after (closed form)", () => {
    const logX = Math.log1p(-0.03);
    assert.equal(regularizedBetaFromLogs(logX, Math.log(0.03), 2, Number.MIN_VALUE), 3 * Number.MIN_VALUE);
    assert.equal(regularizedBetaFromLogs(logX, Math.log(0.03), 2, Number.MIN_VALUE, HALF), Number.MIN_VALUE);
  });

  it("rounds a subnormal I_x(1, b) = −b ln(1 − x) once, off a midpoint the summed parts would land on", () => {
    assert.equal(regularizedBetaFromLogs(-0.00002144563827264581, -10.749999999999998, 1, 2 * Number.MIN_VALUE), 21 * Number.MIN_VALUE);
  });

  it("stays NaN for a NaN ln x, though the route reads only ln(1 − x)", () => {
    assert.ok(Number.isNaN(regularizedBetaFromLogs(Number.NaN, Math.log(0.25), 1, 0.25)));
  });

  it("is ½ at x = ½ for equal tiny shapes, so BETA.INV keeps the right half", () => {
    closeTo(regularizedBetaFromLogs(Math.log(0.5), Math.log(0.5), 3.2e-28, 3.2e-28), 0.5, Number.EPSILON, "a = b = 3.2e-28");
    assert.equal(formulaValue("=BETA.INV(0.499999999999999,3.2E-28,3.2E-28)"), 0);
    const median = formulaValue("=BETA.INV(0.5,1.1E-18,1.1E-18)");
    assert.ok(typeof median === "number" && Math.abs(median - 0.5) < MEDIAN_ROOM, `median ${String(median)}`);
  });
});

const logUniform = (random: Random, fromLog10: number, toLog10: number): number => 10 ** (fromLog10 + random() * (toLog10 - fromLog10));
const baseSeed = Number(process.env["BETA_SMALL_SHAPE_SEED"] ?? Date.now() % 1_000_000);

/** a = 1 or 2 and 1 − x around the turning point, for a b drawn by `drawShape`. */
function drawClosedFormCase(random: Random, drawShape: (random: Random) => number): { a: number; b: number; complement: number } {
  const a = random() < 0.5 ? 1 : 2;
  const b = drawShape(random);
  const fraction = FRACTION_FROM + random() * (FRACTION_TO - FRACTION_FROM);
  return { a, b, complement: (fraction * (b + 1)) / (a + b + 2) };
}

describe(`generated small second shapes around the turning point (seed ${baseSeed}; rerun with BETA_SMALL_SHAPE_SEED=${baseSeed})`, () => {
  it("I_x(1, b) = 1 − (1 − x)^b and I_x(2, b) = 1 − (1 − x)^b (1 + b x) on either side of the turn", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const { a, b, complement } = drawClosedFormCase(random, (draw) => logUniform(draw, LOG10_SHAPE_FROM, Math.log10(SMALL_SHAPE)));
      const lowerPart = a === 1 ? 0 : Math.log1p(b * (1 - complement));
      const expected = -Math.expm1(b * Math.log(complement) + lowerPart);
      closeTo(answer(a, b, complement), expected, REFERENCE_TOLERANCE, `seed ${baseSeed}: a = ${a}, b = ${b}, 1 − x = ${complement}`);
    });
  });

  it("for a subnormal-sized b, b times −ln(1 − x) (less x at a = 2), rounded once", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const { a, b, complement } = drawClosedFormCase(random, (draw) => logUniform(draw, LOG10_SUBNORMAL_FROM, LOG10_SUBNORMAL_TO));
      const expected = b * (-Math.log(complement) - (a === 1 ? 0 : 1 - complement));
      const actual = answer(a, b, complement);
      const label = `seed ${baseSeed}: a = ${a}, b = ${b}, 1 − x = ${complement}: ${actual} vs ${expected}`;
      assert.ok(Math.abs(actual - expected) <= SUBNORMAL_ROOM + REFERENCE_TOLERANCE * expected, label);
    });
  });
});
