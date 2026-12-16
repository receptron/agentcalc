// When the incomplete beta near x = 1 is taken as 1 − (a power series for the other side) (#187). Below the turning point
// that subtraction cancels as the answer shrinks, so there the continued fraction answers; past it the series still does.
// Reference answers at the series' reach come from mpmath (tests/tools/generate_beta_near_one_reference.py).
// Generated cases print their seed; rerun one with BETA_SERIES_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { closeTo } from "./closeness.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import { takesPowerSeries } from "../../src/engine/functions/beta-series-route-math.ts";
import { regularizedBetaFromLogs } from "../../src/engine/functions/special-functions.ts";

// The closed forms' own exp(a ln x) carries a·ln x's rounding, a few ulps of an exponent within the reach.
const CLOSED_FORM_TOLERANCE = 1e-13;
const TRIALS = 400;
const LOG10_SHAPE_FROM = 4;
// Past this, 1 − x nears an ulp of 1 and the answer carries x's own rounding, whichever route takes it.
const LOG10_SHAPE_TO = 14;
const REACH = 8;

const powerOf = (a: number, complement: number): number => Math.exp(a * Math.log1p(-complement));
const closedForm = (a: number, b: number, complement: number): number => (b === 1 ? powerOf(a, complement) : powerOf(a, complement) * (1 + a * complement));
const answer = (a: number, b: number, complement: number): number => regularizedBetaFromLogs(Math.log1p(-complement), Math.log(complement), a, b);

describe("takesPowerSeries", () => {
  it("takes the series past the turning point, with a large shape, within the reach", () => {
    assert.equal(takesPowerSeries(1e-9, 1e8, 1, false), true);
    assert.equal(takesPowerSeries(7.9e-4, 1e4, 1e-3, false), true);
    assert.equal(takesPowerSeries(1e-12, 0.5, 1e12, false), true);
    assert.equal(takesPowerSeries(2 ** -11, 16383.5, 0.5, false), true);
  });

  it("leaves to the fraction below the turning point, small shapes, past the reach, and NaN", () => {
    assert.equal(takesPowerSeries(1e-9, 1e8, 1, true), false);
    assert.equal(takesPowerSeries(1e-3, 9999, 1, false), false);
    assert.equal(takesPowerSeries(9e-4, 1e4, 1e-3, false), false);
    assert.equal(takesPowerSeries(Number.NaN, 1e8, 1, false), false);
    assert.equal(takesPowerSeries(1e-9, Number.NaN, 1, false), false);
  });
});

describe("below the turning point within the series' reach", () => {
  it("answers the issue's example, I_x(a, 1) = x^a, off by much more before", () => {
    const a = 258386611016.45157;
    const complement = 7.757730022644404 / a;
    closeTo(answer(a, 1, complement), powerOf(a, complement), CLOSED_FORM_TOLERANCE, "issue example");
  });
});

const logUniform = (random: Random, fromLog10: number, toLog10: number): number => 10 ** (fromLog10 + random() * (toLog10 - fromLog10));
const baseSeed = Number(process.env["BETA_SERIES_SEED"] ?? Date.now() % 1_000_000);

describe(`generated cases within the series' reach (seed ${baseSeed}; rerun with BETA_SERIES_SEED=${baseSeed})`, () => {
  it("I_x(a, 1) = x^a and I_x(a, 2) = x^a (1 + a (1 − x)) between the turning point and the reach", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const a = logUniform(random, LOG10_SHAPE_FROM, LOG10_SHAPE_TO);
      const b = random() < 0.5 ? 1 : 2;
      const span = b + 1 + random() * (REACH - b - 1);
      const complement = span / (a + b);
      closeTo(answer(a, b, complement), closedForm(a, b, complement), CLOSED_FORM_TOLERANCE, `seed ${baseSeed}: a = ${a}, b = ${b}, 1 − x = ${complement}`);
    });
  });
});
