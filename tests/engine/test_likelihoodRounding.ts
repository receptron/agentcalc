// The GPR likelihood's measured rounding, the gain it lets through, and the rational quadratic's log1p form against
// 60-digit values (mpmath).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { correlations, type KernelSettings } from "../../src/engine/functions/gp-kernel-math.ts";
import { rationalTerms } from "../../src/engine/functions/gp-rational-gradient-math.ts";
import { gpFit } from "../../src/engine/functions/gp-regression-math.ts";
import { isTrustworthyGain, likelihoodRounding, measuredLikelihood } from "../../src/engine/functions/likelihood-rounding-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";

// α at its upper bound, the points a unit apart: (1 + 1/(2α))^−α and its d / d log α, 60-digit values as doubles.
const LARGE_ALPHA = 1e5;
const LARGE_ALPHA_CORRELATION = 0.6065314178739047;
const LARGE_ALPHA_SHAPE_TERM = -7.581592179423296e-7;
// A few units in the last place, and the cancellation left in r/(1 + r) − log1p(r).
const ULPS = 1e-15;
const CANCELLED = 1e-10;
// Where the power form's rounding, amplified by α, shows.
const AMPLIFIED = 1e-12;
const MODERATE_ALPHA = 2.5;
const MATERN_SHAPE = 1.5;

const rq = (shape: number, noise = 1): KernelSettings => ({ kind: "rational_quadratic", amplitude: 1, lengthScale: 1, shape, noise });
const UNIT_APART = [[0], [1]];
const relative = (actual: number, expected: number): number => Math.abs(actual / expected - 1);
const correlationAt = (settings: KernelSettings, form: "power form" | "log1p form"): number => correlations(settings, [[0]], [[1]], form)[0]?.[0] ?? Number.NaN;

describe("the rational quadratic's log1p form", () => {
  it("matches the 60-digit correlation and its α derivative at α's upper bound, where the power form drifts", () => {
    assert.ok(relative(correlationAt(rq(LARGE_ALPHA), "log1p form"), LARGE_ALPHA_CORRELATION) <= ULPS);
    assert.ok(relative(correlationAt(rq(LARGE_ALPHA), "power form"), LARGE_ALPHA_CORRELATION) > AMPLIFIED);
    const term = rationalTerms(1, LARGE_ALPHA_CORRELATION, rq(LARGE_ALPHA), "log1p form").shape;
    assert.ok(relative(term, LARGE_ALPHA_SHAPE_TERM) <= CANCELLED, `${term}`);
  });

  it("agrees with the power form at a moderate α, and leaves the other kernels as they are", () => {
    assert.ok(relative(correlationAt(rq(MODERATE_ALPHA), "log1p form"), correlationAt(rq(MODERATE_ALPHA), "power form")) <= ULPS);
    (["rbf", "matern"] as const).forEach((kind) => {
      const settings = { ...rq(MATERN_SHAPE), kind };
      assert.equal(correlationAt(settings, "log1p form"), correlationAt(settings, "power form"), kind);
    });
  });
});

describe("the likelihood's measured rounding", () => {
  it("grows as the noise falls and the covariance loses its conditioning", () => {
    const roundings = [1, 1e-4, 1e-8].map((noise) => {
      const fit = gpFit(rq(1, noise), [[0], [0.5], [1]], [0, 1, 0]);
      assert.ok(!isSpreadsheetErrorValue(fit));
      return likelihoodRounding(fit);
    });
    assert.ok(roundings.every((value) => Number.isFinite(value) && value > 0));
    assert.ok((roundings[0] ?? 0) < (roundings[1] ?? 0) && (roundings[1] ?? 0) < (roundings[2] ?? 0), JSON.stringify(roundings));
  });

  it("measures in the log1p form, and answers null where that fit is #NUM!", () => {
    const measured = measuredLikelihood(rq(LARGE_ALPHA), UNIT_APART, [0, 1]);
    const fit = gpFit(rq(LARGE_ALPHA), UNIT_APART, [0, 1], "log1p form");
    assert.ok(measured !== null && !isSpreadsheetErrorValue(fit));
    assert.equal(measured.value, fit.logMarginalLikelihood);
    assert.equal(measuredLikelihood(rq(1), UNIT_APART, [Number.NaN, 1]), null);
  });
});

describe("a gain worth taking", () => {
  const at = (value: number, rounding: number) => ({ value, rounding });

  it("is one above both roundings together", () => {
    assert.equal(isTrustworthyGain(at(1.5, 0.2), at(1, 0.2)), true);
    assert.equal(isTrustworthyGain(at(1.4, 0.2), at(1, 0.2)), false);
    assert.equal(isTrustworthyGain(at(1.3, 0.2), at(1, 0.2)), false);
    assert.equal(isTrustworthyGain(at(0.5, 0), at(1, 0)), false);
  });

  it("needs a candidate that can be measured, and beats an incumbent that cannot", () => {
    assert.equal(isTrustworthyGain(null, at(1, 0)), false);
    assert.equal(isTrustworthyGain(null, null), false);
    assert.equal(isTrustworthyGain(at(1, 0), null), true);
    assert.equal(isTrustworthyGain(at(Number.NaN, 0), at(1, 0)), false);
  });
});
