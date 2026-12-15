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
// From where x and the turning point start to keep their distance from 1 only to an ulp of 1.
const LOG10_FIRST_SHAPE_FROM = 15;

/** I_x(a, b) for b = 1 or 2 at 1 − x = complement, from its closed form. */
const closedForm = (a: number, b: number, complement: number): number => {
  const power = Math.exp(a * Math.log1p(-complement));
  return b === 1 ? power : power * (1 + a * complement);
};

const beta = (complement: number, a: number, b: number): number => regularizedBetaFromLogs(Math.log1p(-complement), Math.log(complement), a, b);

describe("the side of the turning point", () => {
  it("is read from x up to ½ and from 1 − x above it", () => {
    assert.equal(turningPoint(1, 1), 0.5);
    assert.equal(turningPoint(LARGEST, LARGEST), 0.5);
    assert.equal(isBelowTurningPoint(0.4, 0.6, 1, 1), true);
    assert.equal(isBelowTurningPoint(0.6, 0.4, 1, 1), false);
    assert.equal(isBelowTurningPoint(0.5, 0.5, 1, 1), false);
    // x and 1 − x as a caller holds them can disagree by their rounding; the smaller of the two decides.
    assert.equal(isBelowTurningPoint(0.3, 0.8, 0, 2), false);
    assert.equal(isBelowTurningPoint(0.7, 0.2, 2, 0), false);
  });

  it("is read from 1 − x where x or the turning point keeps its distance from 1 only to an ulp of 1", () => {
    // x and (a + 1) / (a + b + 2) both round to 1 − 2^-52 here, though 1 − x is over twice b + 1 over a + b + 2.
    assert.equal(isBelowTurningPoint(1 - 2 ** -52, 2.7144659012518293e-16, 288529998044112450, 32.93362099928781), true);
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

  it("answers where x stays below 1 but its turning point has rounded, outside [0, 1] before", () => {
    // Q(b, a (1 − x)) by mpmath at 50 digits, the limit for a huge a, to a relative O(b² / a).
    closeTo(beta(2.7144659012518293e-16, 288529998044112450, 32.93362099928781), 2.3216266557228815e-9, REFERENCE_TOLERANCE, "a near 3e17");
  });

  it("answers BINOM.DIST with a huge n and a small p", () => {
    // (1 − p)^n = e^(−40) for both.
    closeTo(Number(formulaValue("=BINOM.DIST(0,1E20,4E-19,TRUE)")), 4.248354255291589e-18, REFERENCE_TOLERANCE, "n = 1E20");
  });

  it("stays at the upper side's answer where 1 − x is below the turning point", () => {
    closeTo(beta(1e-310, 1e300, 1), closedForm(1e300, 1, 1e-310), REFERENCE_TOLERANCE, "a (1 − x) far below 1");
    // Past the power series' reach, so the fraction answers: Q(10, 10) by mpmath at 50 digits.
    closeTo(beta(1e-19, 1e20, 10), 0.4579297144718522, REFERENCE_TOLERANCE, "a (1 − x) just below b + 1");
  });

  it("agrees with the Poisson limit for a larger second shape, within the front's own rounding", () => {
    // P(Poisson(568) <= 568) by mpmath at 50 digits. The front's exponent keeps a few ulps of b |ln(1 − x)|.
    const [k, n, p] = [568, 1e280, 5.872e-278];
    const tolerance = (k + 1) * Math.abs(Math.log(p)) * Number.EPSILON;
    closeTo(Number(formulaValue(`=BINOM.DIST(${k},${n},${p},TRUE)`)), 0.22096593760327596, tolerance, "k = 568");
  });
});

const baseSeed = Number(process.env["BETA_SIDE_SEED"] ?? Date.now() % 1_000_000);

describe(`generated huge first shapes near x = 1 (seed ${baseSeed}; rerun with BETA_SIDE_SEED=${baseSeed})`, () => {
  it("I_x(a, 1) and I_x(a, 2) are their closed forms", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const a = 10 ** (LOG10_FIRST_SHAPE_FROM + (Math.log10(LARGEST) - LOG10_FIRST_SHAPE_FROM) * random());
      const complement = (SPAN_FROM + (SPAN_TO - SPAN_FROM) * random()) / a;
      const label = `seed ${baseSeed}: a = ${a}, 1 − x = ${complement}`;
      [1, 2].forEach((b) => closeTo(beta(complement, a, b), closedForm(a, b, complement), REFERENCE_TOLERANCE, `${label}, b = ${b}`));
    });
  });

  it("answers within [0, 1] for any second shape and any 1 − x", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const a = 10 ** (LOG10_FIRST_SHAPE_FROM + (Math.log10(LARGEST) - LOG10_FIRST_SHAPE_FROM) * random());
      const b = 10 ** (-3 + 6 * random());
      const complement = 10 ** (-2 + 5 * random()) / a;
      const value = beta(complement, a, b);
      assert.ok(value >= 0 && value <= 1, `seed ${baseSeed}: a = ${a}, b = ${b}, 1 − x = ${complement}: ${value}`);
    });
  });
});
