// The incomplete beta past its turning point with a small second shape (#239): the answer stays small there, and
// 1 − (the upper part) cancelled, so it is taken from ln I_(1−x)(b, a) formed term by term instead.
// Reference answers come from mpmath (tests/tools/generate_beta_small_shape_reference.py) and from closed forms.
// Generated cases print their seed; rerun one with BETA_SMALL_SHAPE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { closeTo } from "./closeness.ts";
import { referenceCases } from "./referenceFixture.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import { logGammaOnePlus, logGammaRise, smallShapePastTurn, takesSmallShapePastTurn } from "../../src/engine/functions/small-shape-past-turn-math.ts";
import { regularizedBetaFromLogs, stirlingCorrectionRise } from "../../src/engine/functions/special-functions.ts";

// The terms of ln I_(1−x)(b, a) each keep a few ulps of b·|ln(1 − x)| and b·ln a, against an answer near b.
const REFERENCE_TOLERANCE = 2e-13;
const FORMULA_TOLERANCE = 1e-14;
const TRIALS = 400;
const LOG10_SHAPE_FROM = -12;
const SMALL_SHAPE = 0.25;
// 1 − x from half the turning point's to twice it, so both sides of the turn are drawn.
const FRACTION_FROM = 0.5;
const FRACTION_TO = 2;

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

describe("ln Γ(1 + b) and ln Γ(a + b) − ln Γ(a)", () => {
  it("is ln Γ(1 + b) by mpmath, and 0 at b = 0", () => {
    closeTo(logGammaOnePlus(0.25), -0.09827183642181316, FORMULA_TOLERANCE, "b = 1/4");
    closeTo(logGammaOnePlus(1e-10), -5.7721566481928616e-11, FORMULA_TOLERANCE, "b = 1e-10");
    assert.equal(logGammaOnePlus(0), 0);
  });

  it("is the rise of ln Γ: ln a at b = 1, −ln √π from ½ to 1, and mpmath's", () => {
    closeTo(logGammaRise(3.7, 1, stirlingCorrectionRise), Math.log(3.7), FORMULA_TOLERANCE, "a = 3.7, b = 1");
    closeTo(logGammaRise(0.5, 0.5, stirlingCorrectionRise), -0.5 * Math.log(Math.PI), FORMULA_TOLERANCE, "a = b = 1/2");
    closeTo(logGammaRise(13, 0.5, stirlingCorrectionRise), 1.272861660582815, FORMULA_TOLERANCE, "a = 13, b = 1/2");
    closeTo(logGammaRise(1e15, 1e-9, stirlingCorrectionRise), 3.4538776394910686e-8, FORMULA_TOLERANCE, "a = 1e15, b = 1e-9");
    closeTo(logGammaRise(1, 1e-10, stirlingCorrectionRise), logGammaOnePlus(1e-10), FORMULA_TOLERANCE, "a = 1 against ln Γ(1 + b)");
    assert.equal(logGammaRise(7, 0, stirlingCorrectionRise), 0);
  });

  it("keeps the rise of Stirling's remainder where it is far below the remainder itself", () => {
    // δ(x) ≈ 1/(12x), so its rise by b is about −b/(12x²).
    closeTo(stirlingCorrectionRise(10, 1e-12), -1e-12 / 1200, 1e-3, "x = 10, b = 1e-12");
    assert.equal(stirlingCorrectionRise(10, 0), 0);
  });
});

describe("takesSmallShapePastTurn", () => {
  it("takes a small b past the turning point, 1 − x within the span", () => {
    assert.equal(takesSmallShapePastTurn(1e-5, 1e4, 1e-3, false), true);
    assert.equal(takesSmallShapePastTurn(0.4, 1, SMALL_SHAPE, false), true);
    assert.equal(takesSmallShapePastTurn(0.5, 0.01, 1e-9, false), true);
    assert.equal(takesSmallShapePastTurn(0.25, 5, 1e-3, false), true);
  });

  it("leaves below the turn, a larger b, a zero b, 1 − x past the span or ½, and NaN", () => {
    assert.equal(takesSmallShapePastTurn(1e-5, 1e4, 1e-3, true), false);
    assert.equal(takesSmallShapePastTurn(1e-5, 1e4, 0.26, false), false);
    assert.equal(takesSmallShapePastTurn(1e-5, 1e4, 0, false), false);
    assert.equal(takesSmallShapePastTurn(1.26e-4, 1e4, 1e-3, false), false);
    assert.equal(takesSmallShapePastTurn(0.51, 0.01, 1e-9, false), false);
    assert.equal(takesSmallShapePastTurn(Number.NaN, 1e4, 1e-3, false), false);
    assert.equal(takesSmallShapePastTurn(1e-5, Number.NaN, 1e-3, false), false);
    assert.equal(takesSmallShapePastTurn(1e-5, 1e4, Number.NaN, false), false);
  });

  it("is I_x(1, b) = 1 − (1 − x)^b on its own", () => {
    const y = 0.3;
    closeTo(smallShapePastTurn(y, Math.log(y), 1, 1e-6, stirlingCorrectionRise), -Math.expm1(1e-6 * Math.log(y)), FORMULA_TOLERANCE, "a = 1");
  });
});

describe("past the turning point with a small second shape (fixtures/beta-small-shape-reference.json)", () => {
  it("matches mpmath", () => {
    referenceCases("beta-small-shape-reference.json", isSmallShapeCase).forEach(({ logX, logComplement, a, b, expected }) =>
      closeTo(regularizedBetaFromLogs(logX, logComplement, a, b), expected, REFERENCE_TOLERANCE, `I(ln x = ${logX}; ${a}, ${b})`),
    );
  });

  it("answers the issue's example, off by much more before", () => {
    const x = 0.999907405463143;
    closeTo(regularizedBetaFromLogs(Math.log(x), Math.log1p(-x), 10798, 0.000021), 4.608430331686701e-6, REFERENCE_TOLERANCE, "issue example");
  });
});

const logUniform = (random: Random, fromLog10: number, toLog10: number): number => 10 ** (fromLog10 + random() * (toLog10 - fromLog10));
const baseSeed = Number(process.env["BETA_SMALL_SHAPE_SEED"] ?? Date.now() % 1_000_000);

describe(`generated small second shapes around the turning point (seed ${baseSeed}; rerun with BETA_SMALL_SHAPE_SEED=${baseSeed})`, () => {
  it("I_x(1, b) = 1 − (1 − x)^b and I_x(2, b) = 1 − (1 − x)^b (1 + b x) on either side of the turn", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const a = random() < 0.5 ? 1 : 2;
      const b = logUniform(random, LOG10_SHAPE_FROM, Math.log10(SMALL_SHAPE));
      const fraction = FRACTION_FROM + random() * (FRACTION_TO - FRACTION_FROM);
      const complement = (fraction * (b + 1)) / (a + b + 2);
      const lowerPart = a === 1 ? 0 : Math.log1p(b * (1 - complement));
      const expected = -Math.expm1(b * Math.log(complement) + lowerPart);
      closeTo(answer(a, b, complement), expected, REFERENCE_TOLERANCE, `seed ${baseSeed}: a = ${a}, b = ${b}, 1 − x = ${complement}`);
    });
  });
});
