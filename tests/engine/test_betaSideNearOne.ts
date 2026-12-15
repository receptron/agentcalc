// The incomplete beta's side, below or past the turning point, when x = exp(ln x) rounds to 1 and only 1 − x,
// taken from ln(1 − x), still holds its distance from 1. References are closed forms: I_x(a, 1) = x^a and
// I_x(a, 2) = x^a (1 + a (1 − x)); the fixture in test_betaHugeSecondShape.ts holds high-precision mirrored cases.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { closeTo } from "./closeness.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { forTrials } from "./seededRandom.ts";
import { isBelowTurningPoint, turningPoint } from "../../src/engine/functions/beta-side-math.ts";
import { regularizedBetaFromLogs } from "../../src/engine/functions/special-functions.ts";

// The front's exponent sums terms near 700 here; a few ulps of each.
const REFERENCE_TOLERANCE = 2e-12;
const TRIALS = 400;
const LARGEST = 1.7976931348623157e308;
// Past the power series' reach, (a + b)(1 − x) above 8, whose 1 − series cancels for small answers.
const SPAN_FROM = 9;
const SPAN_TO = 100;

/** I_x(a, b) for b = 1 or 2 at 1 − x = complement, from its closed form. */
const closedForm = (a: number, b: number, complement: number): number => {
  const power = Math.exp(a * Math.log1p(-complement));
  return b === 1 ? power : power * (1 + a * complement);
};

const beta = (complement: number, a: number, b: number): number => regularizedBetaFromLogs(Math.log1p(-complement), Math.log(complement), a, b);

describe("the side of the turning point", () => {
  it("is read from x as before wherever x is below 1", () => {
    assert.equal(turningPoint(1, 1), 0.5);
    assert.equal(turningPoint(LARGEST, LARGEST), 0.5);
    assert.equal(isBelowTurningPoint(0.4, 0.6, 1, 1), true);
    assert.equal(isBelowTurningPoint(0.6, 0.4, 1, 1), false);
    assert.equal(isBelowTurningPoint(0.5, 0.5, 1, 1), false);
    // x and 1 − x as a caller holds them can disagree by their rounding; below 1, x decides.
    assert.equal(isBelowTurningPoint(0.7, 0.2, 2, 0), true);
    // 1 − 2^-53 against a turning point that rounds to 1: below it, as main decides.
    assert.equal(isBelowTurningPoint(1 - 2 ** -53, 2 ** -53, 1e17, 1), true);
  });

  it("is read from 1 − x where x rounds to 1", () => {
    assert.equal(isBelowTurningPoint(1, 4e-307, 1e308, 1), true);
    assert.equal(isBelowTurningPoint(1, 1e-310, 1e300, 1), false);
    assert.equal(isBelowTurningPoint(1, turningPoint(1, 1e20), 1e20, 1), false);
    assert.equal(isBelowTurningPoint(1, 0, 1e20, 1), false);
  });

  it("is past the turning point for a NaN input", () => {
    assert.equal(isBelowTurningPoint(1, Number.NaN, 1e20, 1), false);
    assert.equal(isBelowTurningPoint(Number.NaN, 0.5, 1, 1), false);
  });
});

describe("the incomplete beta where x rounds to 1", () => {
  it("answers the issue's examples, outside [0, 1] before", () => {
    [
      [1e20, 1, 40 / 1e20],
      [1e100, 2, 40 / 1e100],
      [1e152, 1, 40 / 1e152],
    ].forEach(([a = 1, b = 1, complement = 1]) => {
      closeTo(beta(complement, a, b), closedForm(a, b, complement), REFERENCE_TOLERANCE, `a = ${a}, b = ${b}`);
    });
  });

  it("answers BINOM.DIST with a huge n and a small p", () => {
    // (1 − p)^n = e^(−40) for both.
    closeTo(Number(formulaValue("=BINOM.DIST(0,1E20,4E-19,TRUE)")), 4.248354255291589e-18, REFERENCE_TOLERANCE, "n = 1E20");
  });

  it("stays at the upper side's answer where 1 − x is below the turning point", () => {
    closeTo(beta(1e-310, 1e300, 1), closedForm(1e300, 1, 1e-310), REFERENCE_TOLERANCE, "a (1 − x) far below 1");
  });
});

const baseSeed = Number(process.env["BETA_SIDE_SEED"] ?? Date.now() % 1_000_000);

describe(`generated huge first shapes near x = 1 (seed ${baseSeed}; rerun with BETA_SIDE_SEED=${baseSeed})`, () => {
  it("I_x(a, 1) and I_x(a, 2) are their closed forms", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const a = 10 ** (17 + (Math.log10(LARGEST) - 17) * random());
      const complement = (SPAN_FROM + (SPAN_TO - SPAN_FROM) * random()) / a;
      const label = `seed ${baseSeed}: a = ${a}, 1 − x = ${complement}`;
      [1, 2].forEach((b) => closeTo(beta(complement, a, b), closedForm(a, b, complement), REFERENCE_TOLERANCE, `${label}, b = ${b}`));
    });
  });

  it("answers within [0, 1] for any second shape and any 1 − x", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const a = 10 ** (17 + (Math.log10(LARGEST) - 17) * random());
      const b = 10 ** (-3 + 6 * random());
      const complement = 10 ** (-2 + 5 * random()) / a;
      const value = beta(complement, a, b);
      assert.ok(value >= 0 && value <= 1, `seed ${baseSeed}: a = ${a}, b = ${b}, 1 − x = ${complement}: ${value}`);
    });
  });
});
