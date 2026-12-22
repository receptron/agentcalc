// BAYES.ABTEST at ordinary counts beside priors near 0 or the largest double, the expected loss's positive series
// below B's mean, and the integral lifted from far below 1, against mpmath
// (tests/tools/generate_bayes_extreme_prior_reference.py).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { lossBelowMean, MAX_TERMS, termsToSettle } from "../../src/engine/functions/beta-loss-series-math.ts";
import { pointAtX, type UnitPoint } from "../../src/engine/functions/beta-quadrature-math.ts";
import { LIFT_BELOW, liftedIntegral, liftFor, ZERO_LIFT } from "../../src/engine/functions/lifted-integral-math.ts";

// The quadrature's own relative tolerance is 1e-12; these answers are held a little wider than it.
const FORMULA_AGREEMENT = 1e-11;
// Deep tails beside a B whose mean is near 1, where the loss's difference form still cancels: the suite's agreement.
const DEEP_TAIL_AGREEMENT = 1e-9;
// A subnormal answer is a count of the smallest double: it is held to within a few of them.
const SUBNORMAL_UNITS = 4;
// The series sums positive terms, each to a few roundings, beside a front e^E whose exponent carries ε·|E|.
const SERIES_AGREEMENT = 1e-12;

interface FormulaCase {
  kind: "formula";
  formula: string;
  expected: number[];
  deepTail?: boolean;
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
  const deepTail: unknown = Reflect.get(value, "deepTail");
  const isNumberList = Array.isArray(expected) && expected.every((v) => typeof v === "number");
  if (kind === "formula") return typeof Reflect.get(value, "formula") === "string" && isNumberList && (deepTail === undefined || typeof deepTail === "boolean");
  return kind === "point" && numbersAt(value, ["x", "alpha", "beta", "expected"]);
};
const REFERENCES = referenceCases("bayes-extreme-prior-reference.json", isReferenceCase);
const isFormulaCase = (reference: ReferenceCase): reference is FormulaCase => reference.kind === "formula";
const isPointCase = (reference: ReferenceCase): reference is PointCase => reference.kind === "point";

const answers = (formula: string): unknown[] => spilledBeside(formula, [[0]]).flat();
const relativelyClose = (found: unknown, expected: number, tolerance: number): boolean =>
  typeof found === "number" && Math.abs(found - expected) <= Math.max(tolerance * Math.abs(expected), SUBNORMAL_UNITS * Number.MIN_VALUE);

describe("BAYES.ABTEST beside extreme priors against mpmath", () => {
  REFERENCES.filter(isFormulaCase).forEach(({ formula, expected, deepTail }) => {
    it(formula, () => {
      const found = answers(formula);
      const agreement = deepTail === true ? DEEP_TAIL_AGREEMENT : FORMULA_AGREEMENT;
      assert.equal(found.length, expected.length);
      expected.forEach((value, index) => assert.ok(relativelyClose(found[index], value, agreement), `${index}: ${String(found[index])} vs ${value}`));
    });
  });
});

describe("BAYES.ABTEST where no double can place an arm", () => {
  // Exactly 1/2 for the equal arms, but a prior β of 1E-310 puts A's mass past the largest logit, and 1E308 arms
  // overflow their shapes' sum: #NUM! rather than a wrong 0, as past ordinary counts.
  ["1,1,1,1,0.5,1E-310", "0,0,0,0,1E308,1E308", "1000,1000,0,1000,0.5,1E-310"].forEach((arms) => {
    ["prob_b_better", "expected_loss", "lift_interval"].forEach((part) => {
      it(`${arms} ${part}`, () => assert.equal(answers(`=BAYES.ABTEST(${arms},"${part}")`)[0], "#NUM!"));
    });
  });

  it("counts the failures before adding a prior that a trial would round away", () => {
    const [found] = answers("=BAYES.ABTEST(1,1,1,2,0.5,1E-20)");
    assert.ok(typeof found === "number" && found > 0, String(found));
  });
});

describe("the expected loss's series below B's mean", () => {
  REFERENCES.filter(isPointCase).forEach(({ x, alpha, beta, expected }) => {
    it(`x = ${x} beside Beta(${alpha}, ${beta})`, () => {
      const found = lossBelowMean(pointAtX(x), { alpha, beta });
      assert.ok(relativelyClose(found, expected, SERIES_AGREEMENT), `${String(found)} vs ${expected}`);
    });
  });

  it("takes x from ln x where a logit point's x reads 0", () => {
    const logX = -720;
    const kept: UnitPoint = { x: Math.exp(logX), logX, logComplement: -Math.exp(logX) };
    const read: UnitPoint = { ...kept, x: 0 };
    // A loss below x itself, so subnormal beside a subnormal x: a shape far below 1 keeps it above 0.
    const shape = { alpha: 0.01, beta: 1e300 };
    assert.equal(lossBelowMean(read, shape), lossBelowMean(kept, shape));
    assert.ok((lossBelowMean(read, shape) ?? 0) > 0);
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

describe("an integral taken again lifted from far below 1", () => {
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
