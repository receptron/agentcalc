// BAYES.ABTEST at ordinary counts beside priors near 0 or the largest double, the expected loss's positive series
// below B's mean, and the integral lifted from far below 1, against mpmath
// (tests/tools/generate_bayes_extreme_prior_reference.py).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { expectedLossOfB } from "../../src/engine/functions/ab-test-math.ts";
import { lossBelowMean, MAX_TERMS, termsToSettle } from "../../src/engine/functions/beta-loss-series-math.ts";
import { FAR_LOGIT } from "../../src/engine/functions/beta-far-tail-math.ts";
import { bracketedUpperTail, LARGE_COUNT_QUADRATURE, overBetaUpperTail } from "../../src/engine/functions/beta-quadrature-large-count-math.ts";
import {
  belowCeilingLogits,
  ORDINARY_COUNT_QUADRATURE,
  pointAtLogit,
  pointAtX,
  placedSpacingsInX,
  RELATIVE_TOLERANCE,
  SPREADS,
  TAIL_E_FOLDS,
  type BetaQuadrature,
  type UnitPoint,
} from "../../src/engine/functions/beta-quadrature-math.ts";
import { LIFT_BELOW, liftedIntegral, liftFor, ZERO_LIFT } from "../../src/engine/functions/lifted-integral-math.ts";
import { integrate } from "../../src/engine/functions/quadrature.ts";

// The quadrature's own relative tolerance is 1e-12; these answers are held a little wider than it.
const FORMULA_AGREEMENT = 1e-11;
// Deep tails beside a B whose mean is near 1, where the loss's difference form still cancels: the suite's agreement.
const DEEP_TAIL_AGREEMENT = 1e-9;
// An arm whose spread spans few doubles' spacings, at least PLACED_SPACINGS: a double places x only to a fraction of
// it, which bounds the agreement, as at large counts.
const NARROW_AGREEMENT = 1e-6;
// A subnormal answer is a count of the smallest double: it is held to within a few of them.
const SUBNORMAL_UNITS = 4;
// The series sums positive terms, each to a few roundings, beside a front e^E whose exponent carries ε·|E|.
const SERIES_AGREEMENT = 1e-12;

interface FormulaCase {
  kind: "formula";
  formula: string;
  expected: number[];
  deepTail?: boolean;
  narrow?: boolean;
}
interface PointCase {
  kind: "point";
  x: number;
  alpha: number;
  beta: number;
  expected: number;
}
type ReferenceCase = FormulaCase | PointCase;

const numbersAt = (value: object, keys: readonly string[]): boolean => keys.every((key) => typeof Reflect.get(value, key) === "number");
const isReferenceCase = (value: unknown): value is ReferenceCase => {
  if (!isObject(value)) return false;
  const kind = Reflect.get(value, "kind");
  const expected: unknown = Reflect.get(value, "expected");
  const isNumberList = Array.isArray(expected) && expected.every((v) => typeof v === "number");
  const flagsOk = ["deepTail", "narrow"].every((key) => [undefined, true, false].includes(Reflect.get(value, key)));
  if (kind === "formula") return typeof Reflect.get(value, "formula") === "string" && isNumberList && flagsOk;
  return kind === "point" && numbersAt(value, ["x", "alpha", "beta", "expected"]);
};
const REFERENCES = referenceCases("bayes-extreme-prior-reference.json", isReferenceCase);
const isFormulaCase = (reference: ReferenceCase): reference is FormulaCase => reference.kind === "formula";
const isPointCase = (reference: ReferenceCase): reference is PointCase => reference.kind === "point";

const answers = (formula: string): unknown[] => spilledBeside(formula, [[0]]).flat();
const relativelyClose = (found: unknown, expected: number, tolerance: number): boolean =>
  typeof found === "number" && Math.abs(found - expected) <= Math.max(tolerance * Math.abs(expected), SUBNORMAL_UNITS * Number.MIN_VALUE);

describe("BAYES.ABTEST beside extreme priors against mpmath", () => {
  REFERENCES.filter(isFormulaCase).forEach(({ formula, expected, deepTail, narrow }) => {
    it(formula, () => {
      const found = answers(formula);
      const agreement = narrow === true ? NARROW_AGREEMENT : deepTail === true ? DEEP_TAIL_AGREEMENT : FORMULA_AGREEMENT;
      assert.equal(found.length, expected.length);
      expected.forEach((value, index) => assert.ok(relativelyClose(found[index], value, agreement), `${index}: ${String(found[index])} vs ${value}`));
    });
  });
});

// Over x each node is its own point; over t the point's x rounds beside its exact logarithms, which costs equal 1E18
// arms more than this.
const PLACED_IN_X_AGREEMENT = 1e-9;

describe("BAYES.ABTEST over x wherever a double places A there", () => {
  it("answers equal arms a double places in x to more than the placement bound", () => {
    assert.ok(relativelyClose(answers("=BAYES.ABTEST(0,0,0,0,1E18,1E18)")[0], 0.5, PLACED_IN_X_AGREEMENT));
  });
});

describe("BAYES.ABTEST where no double can place an arm", () => {
  // Exactly 1/2 for the equal arms, but 1E308 arms overflow their shapes' sum, and 1E200 or 1E20 arms spread across
  // fewer doubles than either coordinate places, as do 1E18 or 1E16 beside 1E308, whose point is read through a
  // logarithm hundreds of units from 0: #NUM! rather than a wrong answer.
  ["0,0,0,0,1E308,1E308", "0,0,0,0,1E200,1E200", "0,0,0,0,1E20,1E20", "0,0,0,0,1E18,1E308", "0,0,0,0,1E16,1E308", "0,0,0,0,1E308,1E16"].forEach((arms) => {
    ["prob_b_better", "expected_loss", "lift_interval"].forEach((part) => {
      it(`${arms} ${part}`, () => assert.equal(answers(`=BAYES.ABTEST(${arms},"${part}")`)[0], "#NUM!"));
    });
  });

  // A prior β of 1E-310 puts A's mass past the largest logit: P(B > A) takes that part in closed form, while the
  // loss and the lift's distribution have none and answer #NUM! rather than a wrong answer.
  ["1,1,1,1,0.5,1E-310", "1000,1000,0,1000,0.5,1E-310"].forEach((arms) => {
    ["expected_loss", "lift_interval"].forEach((part) => {
      it(`${arms} ${part}`, () => assert.equal(answers(`=BAYES.ABTEST(${arms},"${part}")`)[0], "#NUM!"));
    });
  });

  // P(A < 3/4) and P(B > 3/4) bound it, each far below the smallest double.
  it("answers 0 for 1000,1000,0,1000,0.5,1E-310's P(B > A)", () => assert.equal(answers("=BAYES.ABTEST(1000,1000,0,1000,0.5,1E-310)")[0], 0));

  // Only the integrated arm must be placed: the exact sum, and a B read only through its distribution, answer.
  it("answers where only an arm that is not integrated is unplaceable", () => {
    assert.ok(relativelyClose(answers("=BAYES.ABTEST(1,1,1,1,1,1E-310)")[0], 0.5, FORMULA_AGREEMENT));
    assert.equal(answers("=BAYES.ABTEST(0,1,0,0,0.5,1E-310)")[0], 1);
  });

  it("counts the failures before adding a prior that a trial would round away", () => {
    const [found] = answers("=BAYES.ABTEST(1,1,1,2,0.5,1E-20)");
    assert.ok(typeof found === "number" && found > 0, String(found));
  });
});

describe("BAYES.ABTEST at large counts where A's spread is under a double's spacing", () => {
  // These A's spread in x is under a double's spacing at the mean and their logit spread too narrow to place: B's
  // distribution at A's outermost spreads brackets P(B > A), which equal arms leave wide open.
  it("answers #NUM! for such equal arms, beside a huge prior α or not", () => {
    [
      "1.2E31,2.4E31,1.2E31,2.4E31",
      "1E40,2E40,1E40,2E40",
      "1E300,2E300,1E300,2E300",
      "0,1E20,0,1E20,1E300,1",
      "0,1E40,0,1E40,1E100,1",
      "0,1E87,0,1E87,1E300,1",
    ].forEach((arms) => assert.equal(answers(`=BAYES.ABTEST(${arms})`)[0], "#NUM!", arms));
  });
  it("answers #NUM! where B's distribution changes across A past the tolerance, below the smallest normal too", () => {
    assert.equal(answers("=BAYES.ABTEST(1E40,2E40,1000000,2054000)")[0], "#NUM!");
  });
  // B lies about twenty of A's spreads below A, far narrower: a window short of that would read 0 at both ends.
  it("answers #NUM! for a narrow B inside A's window, though outside A's bulk", () => {
    assert.equal(answers("=BAYES.ABTEST(0,1E20,1E32,1.00000001E32,1.0001000161682042E28,1)")[0], "#NUM!");
  });
  // The logit centres lie far more spreads apart than the bracket is wide: B's distribution is 0 or 1 at both of A's
  // outermost spreads.
  it("picks the winner between such arms far apart, either way round", () => {
    [
      ["0,1E20,0,1.0000001E20,1E300,1", 0],
      ["0,1.0000001E20,0,1E20,1E300,1", 1],
      ["1E40,2E40,1E40,2.1E40", 0],
      ["1E40,2.1E40,1E40,2E40", 1],
      ["1E32,2E32,1E32,1.9999999999999E32", 1],
      ["1E32,2E32,1E32,2.0000000000001E32", 0],
    ].forEach(([arms, expected]) => assert.equal(answers(`=BAYES.ABTEST(${String(arms)})`)[0], expected, String(arms)));
  });
});

describe("the bracket over an unheld A", () => {
  const unheld = { alpha: 1e40 + 1, beta: 1e40 + 1 };
  it("answers NaN for ends out of order or outside [0, 1], and their mean where they agree", () => {
    const ends = (low: number, high: number) => (point: UnitPoint) => (point.x < 1 / 2 ? low : high);
    assert.ok(Number.isNaN(bracketedUpperTail(unheld, ends(0.2, 0.3))));
    assert.ok(Number.isNaN(bracketedUpperTail(unheld, ends(1.5, 1.5))));
    assert.ok(Number.isNaN(bracketedUpperTail(unheld, ends(-0.5, -0.5))));
    assert.ok(Number.isNaN(bracketedUpperTail(unheld, ends(0.3, 0.2))));
    assert.equal(bracketedUpperTail(unheld, ends(0.25, 0.25)), 0.25);
  });
  it("answers the mean of distinct ends within the relative tolerance and NaN just past it", () => {
    const ends = (low: number, high: number) => (point: UnitPoint) => (point.x < 1 / 2 ? low : high);
    const within = 0.25 * (1 + RELATIVE_TOLERANCE / 2);
    assert.equal(bracketedUpperTail(unheld, ends(within, 0.25)), (within + 0.25) / 2);
    assert.ok(Number.isNaN(bracketedUpperTail(unheld, ends(0.25 * (1 + 2 * RELATIVE_TOLERANCE), 0.25))));
  });
  it("answers NaN for distinct subnormal ends, however close, and equal ones as they are", () => {
    const ends = (low: number, high: number) => (point: UnitPoint) => (point.x < 1 / 2 ? low : high);
    assert.ok(Number.isNaN(bracketedUpperTail(unheld, ends(1e-310 + 5e-324, 1e-310))));
    assert.equal(bracketedUpperTail(unheld, ends(1e-310, 1e-310)), 1e-310);
  });
  it("keeps main's integral beside a B whose shape overflows past the largest double", () => {
    assert.deepEqual(answers("=BAYES.ABTEST(0,1E40,1E308,1.5E308,1E308,1)"), [0]);
  });
  it("keeps main's integral beside a B with either shape below 1, and brackets one with both at 1", () => {
    [
      ["10001,10001,1,0.5", 0],
      ["10001,10001,1,1", 1],
      ["0,0,0.5,1", 0],
    ].forEach(([tail, expected]) => assert.deepEqual(answers(`=BAYES.ABTEST(1E40,2E40,${tail})`), [expected], String(tail)));
    // A uniform B takes the exact sum through the formula, so the bracket is called directly.
    assert.equal(overBetaUpperTail(unheld, { alpha: 1, beta: 1 }), 0.5);
  });
  it("keeps main's integral for an A at exactly one spacing", () => {
    const oneSpacing = { alpha: 1.014120480182584e31, beta: 1.014120480182584e31 };
    assert.equal(placedSpacingsInX(oneSpacing), 1);
    assert.ok(Number.isFinite(overBetaUpperTail(oneSpacing, oneSpacing)));
  });
});

describe("the product's breaks below the ceiling", () => {
  const tinyBetaA = { alpha: 1e9, beta: 1e-97 };
  it("places them where B's centre lies below A's and the ceiling cuts A's bound", () => {
    assert.equal(belowCeilingLogits(tinyBetaA, { alpha: 50000, beta: 50 }).length > 0, true);
  });
  it("places none where B's centre is at or above A's", () => {
    assert.deepEqual(belowCeilingLogits(tinyBetaA, tinyBetaA), []);
    assert.deepEqual(belowCeilingLogits(tinyBetaA, { alpha: 1e9, beta: 1e-98 }), []);
  });
  it("places none for a concentrated A, from βA = 1 up", () => {
    assert.deepEqual(belowCeilingLogits({ alpha: 1.79e308, beta: 1 }, { alpha: 1.79e308, beta: 801 }), []);
    assert.deepEqual(belowCeilingLogits({ alpha: 1.7e308, beta: 2800 }, { alpha: 1.7e308, beta: 2801 }), []);
  });
  it("places none where the ceiling does not cut A's bound", () => {
    assert.deepEqual(belowCeilingLogits({ alpha: 1e9, beta: 0.5 }, { alpha: 50, beta: 50 }), []);
    const atCeiling = TAIL_E_FOLDS / FAR_LOGIT;
    assert.deepEqual(belowCeilingLogits({ alpha: atCeiling, beta: atCeiling }, { alpha: atCeiling, beta: atCeiling + 1 }), []);
  });
  it("measures the cut from the reach it is given", () => {
    const a = { alpha: 1e10, beta: 0.5 };
    const b = { alpha: 1e-4, beta: 0.5 };
    assert.deepEqual(belowCeilingLogits(a, b), []);
    assert.equal(belowCeilingLogits(a, b, [b]).length, SPREADS.length);
  });
  // Each bound passes the ceiling only once A's tail length is added to the largest of A's centre, 0 and the reach.
  [
    { a: { alpha: 1e10, beta: 0.5 }, b: { alpha: 0.003, beta: 0.5 }, reach: true, cuts: true },
    { a: { alpha: 1e10, beta: 0.5 }, b: { alpha: 0.005, beta: 0.5 }, reach: true, cuts: false },
    { a: { alpha: 1e300, beta: 0.5 }, b: { alpha: 1e300, beta: 1.5 }, reach: false, cuts: true },
    { a: { alpha: 1e-10, beta: 0.06 }, b: { alpha: 1e-10, beta: 1.06 }, reach: false, cuts: true },
  ].forEach(({ a, b, reach, cuts }) => {
    it(`${cuts ? "places" : "places none"} for A ${a.alpha}, ${a.beta} beside B ${b.alpha}, ${b.beta}${reach ? " as reach" : ""}`, () => {
      assert.equal(belowCeilingLogits(a, b, reach ? [b] : []).length, cuts ? SPREADS.length : 0);
    });
  });
  it("keeps the product's centre where its α sum overflows", () => {
    const logits = belowCeilingLogits({ alpha: 1e308, beta: 1e-200 }, { alpha: 1e308, beta: 50 });
    assert.ok(logits.includes(Math.log(1e308) + Math.LN2 - Math.log(50)), `${logits.join()}`);
    assert.ok(logits.every(Number.isFinite));
  });
});

describe("the expected loss's series below B's mean", () => {
  REFERENCES.filter(isPointCase).forEach(({ x, alpha, beta, expected }) => {
    it(`x = ${x} beside Beta(${alpha}, ${beta})`, () => {
      const found = lossBelowMean(pointAtX(x), { alpha, beta });
      assert.ok(relativelyClose(found, expected, SERIES_AGREEMENT), `${String(found)} vs ${expected}`);
    });
  });

  it("is reached with x from ln x where a logit point's x reads 0", () => {
    const logX = -720;
    const kept: UnitPoint = { x: Math.exp(logX), logX, logComplement: -Math.exp(logX) };
    const read: UnitPoint = { ...kept, x: 0 };
    // A loss below x itself, so subnormal beside a subnormal x: a shape far below 1 keeps it above 0.
    const shape = { alpha: 0.01, beta: 1e300 };
    const conditional = ORDINARY_COUNT_QUADRATURE.conditionalLoss(shape);
    assert.equal(conditional(read), lossBelowMean(kept, shape));
    assert.ok(conditional(read) > 0);
  });

  it("is not taken at or past the mean, at 0, or for a point that is not a number", () => {
    const shape = { alpha: 3, beta: 5 };
    [3 / 8, 0.5, 0.99].forEach((x) => assert.equal(lossBelowMean(pointAtX(x), shape), null, `${x}`));
    assert.equal(lossBelowMean({ x: 0, logX: Number.NEGATIVE_INFINITY, logComplement: 0 }, shape), null);
    assert.equal(lossBelowMean({ x: Number.NaN, logX: Number.NaN, logComplement: Number.NaN }, shape), null);
  });

  it("is not taken where it would not settle within MAX_TERMS", () => {
    // Just below the mean of a wide B the ratio of consecutive terms is near 1.
    assert.equal(lossBelowMean(pointAtX(0.4999), { alpha: 1e6, beta: 1e6 }), null);
  });

  it("settles within MAX_TERMS only for a ratio below 1", () => {
    assert.equal(termsToSettle(0), 1);
    const half = termsToSettle(0.5);
    assert.ok(half !== null && half > 1 && half < MAX_TERMS, String(half));
    [1, 1.5, 0.9999, Number.NaN, Number.POSITIVE_INFINITY].forEach((rho) => assert.equal(termsToSettle(rho), null, `${rho}`));
  });
});

describe("integrate between ends near the largest double", () => {
  // ∫ 1/(1 + (x/s)²) over [−L, L] is 2s·atan(L/s); L + L and L − (−L) overflow, so each piece's midpoint must not.
  it("integrates a wide bump across the whole double range", () => {
    const [scale, end] = [1e307, Number.MAX_VALUE];
    const found = integrate((x) => 1 / (1 + (x / scale) ** 2), [-end, end], FORMULA_AGREEMENT);
    assert.ok(relativelyClose(found, 2 * scale * Math.atan(end / scale), FORMULA_AGREEMENT), String(found));
  });
});

describe("the expected loss split at 1/2", () => {
  const whole: BetaQuadrature = { ...ORDINARY_COUNT_QUADRATURE, splitsLossAtHalf: false };

  // Arms on either side of 1/2 and across it, where the whole integral is accurate: the parts add up to it.
  [
    [
      { alpha: 30, beta: 2 },
      { alpha: 40, beta: 3 },
    ],
    [
      { alpha: 2, beta: 30 },
      { alpha: 3, beta: 40 },
    ],
    [
      { alpha: 3, beta: 2 },
      { alpha: 2, beta: 3 },
    ],
    [
      { alpha: 0.5, beta: 0.5 },
      { alpha: 4, beta: 1 },
    ],
  ].forEach(([a = { alpha: 1, beta: 1 }, b = { alpha: 1, beta: 1 }]) => {
    it(`adds up to the whole integral for Beta(${a.alpha}, ${a.beta}) beside Beta(${b.alpha}, ${b.beta})`, () => {
      const split = expectedLossOfB(a, b, ORDINARY_COUNT_QUADRATURE);
      assert.ok(relativelyClose(split, expectedLossOfB(a, b, whole), FORMULA_AGREEMENT), String(split));
    });
  });

  it("is taken on the ordinary route only", () => {
    assert.equal(ORDINARY_COUNT_QUADRATURE.splitsLossAtHalf, true);
    assert.equal(LARGE_COUNT_QUADRATURE.splitsLossAtHalf, false);
  });
});

describe("the conditional loss at a subnormal point", () => {
  // Past t ≈ −709.8 a logit point's x reads 0; past B's mean the difference form takes over, and must see the same x.
  it("is not negative where the point lies past a tiny mean", () => {
    const b = { alpha: 0.5, beta: 1e308 };
    const loss = ORDINARY_COUNT_QUADRATURE.conditionalLoss(b)(pointAtLogit(-709.8));
    assert.ok(loss >= 0, String(loss));
  });
});

describe("an integral taken again lifted from far below 1", () => {
  it("takes a zero again at ZERO_LIFT, keeping what that recovers", () => {
    const recovered = 5;
    assert.equal(
      liftedIntegral((lift) => (lift === ZERO_LIFT ? recovered : 0)),
      recovered / ZERO_LIFT,
    );
  });

  it("answers once where the value is not far below 1", () => {
    const lifts: number[] = [];
    assert.equal(
      liftedIntegral((lift) => {
        lifts.push(lift);
        return 0.25 * lift;
      }),
      0.25,
    );
    assert.deepEqual(lifts, [1]);
  });

  it("scales the lifted answer back, and keeps a true zero and a NaN", () => {
    const tiny = 3e-300;
    assert.equal(
      liftedIntegral((lift) => tiny * lift),
      tiny,
    );
    assert.equal(
      liftedIntegral(() => 0),
      0,
    );
    assert.ok(Number.isNaN(liftedIntegral(() => Number.NaN)));
  });

  it("keeps the unlifted answer where the lifted one is not finite", () => {
    assert.equal(
      liftedIntegral((lift) => (lift === 1 ? 1e-200 : Number.POSITIVE_INFINITY)),
      1e-200,
    );
  });

  it("lifts toward 1 by all but its margin, and a zero by ZERO_LIFT", () => {
    assert.equal(liftFor(0), ZERO_LIFT);
    [LIFT_BELOW / 2, 1e-300, Number.MIN_VALUE].forEach((value) => {
      const lifted = value * liftFor(value);
      assert.ok(Number.isFinite(liftFor(value)) && lifted < 1 && lifted > 0, `${value}`);
    });
  });
});
