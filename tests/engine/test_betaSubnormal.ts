// The incomplete beta where its answer is a subnormal double (#141): a front x^a (1−x)^b / B(a, b) below the
// doubles is still lifted by 1/a, and a front between half the smallest double and the smallest rounds up to it.
// Reference multiples of the smallest double come from mpmath (tests/tools/generate_beta_subnormal_reference.py).
// Generated cases print their seed; rerun one with BETA_SUBNORMAL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valuesOf } from "./formulaColumns.ts";
import { referenceCases } from "./referenceFixture.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import { LOG_HALF_SMALLEST, lowerFrontLift, lowerTailFromFront } from "../../src/engine/functions/beta-lower-front-math.ts";
import { logBeta, regularizedBetaFromLogs } from "../../src/engine/functions/special-functions.ts";

// The answer's own error, relative, on top of the half a subnormal its rounding may take.
const RELATIVE_TOLERANCE = 1e-12;
const HALF = 0.5;
const TRIALS = 400;

interface SubnormalCase {
  logX: number;
  logComplement: number;
  a: number;
  b: number;
  ratio: number;
}

const isSubnormalCase = (value: unknown): value is SubnormalCase =>
  typeof value === "object" && value !== null && ["logX", "logComplement", "a", "b", "ratio"].every((key) => typeof Reflect.get(value, key) === "number");

/** The answer within half a subnormal (plus its relative error) of `ratio` smallest doubles. */
function assertSubnormal(answer: number, ratio: number, label: string): void {
  const units = answer / Number.MIN_VALUE;
  assert.ok(Math.abs(units - ratio) <= HALF + ratio * RELATIVE_TOLERANCE, `${label}: ${units} smallest doubles, expected ${ratio}`);
}

describe("regularizedBetaFromLogs at the bottom of the doubles", () => {
  it("matches mpmath on either side of each rounding boundary", () => {
    referenceCases("beta-subnormal-reference.json", isSubnormalCase).forEach(({ logX, logComplement, a, b, ratio }) =>
      assertSubnormal(regularizedBetaFromLogs(logX, logComplement, a, b), ratio, `I(ln x = ${logX}; ${a}, ${b})`),
    );
  });

  it("answers the issue's examples", () => {
    // (2/π)·√x at x = 1.25·10^-647 (past the doubles, so given by its logarithm) is below half the smallest
    // double by mpmath, so 0 is the rounded answer.
    const issueLogX = Math.log(1.25) - 647 * Math.LN10;
    assert.equal(regularizedBetaFromLogs(issueLogX, 0, HALF, HALF), 0);
    assert.equal(regularizedBetaFromLogs(issueLogX + 2 * Math.LN2, 0, HALF, HALF), Number.MIN_VALUE);
    assert.deepEqual(
      valuesOf(
        ["=CORREL.TEST(A1:A3,B1:B3)"],
        [
          [1, -1, 0],
          [1, -1, 1e-323],
        ],
      ),
      [Number.MIN_VALUE],
    );
  });

  it("still answers 0 far below the doubles and 1 on the upper side", () => {
    assert.equal(regularizedBetaFromLogs(-1e6, 0, HALF, 3), 0);
    assert.equal(regularizedBetaFromLogs(-1e-300, Math.log(1e-300), 3, HALF), 1);
  });
});

describe("lowerFrontLift", () => {
  it("is −ln a below a shape of 1 and 0 from 1 up", () => {
    assert.equal(lowerFrontLift(HALF), Math.LN2);
    assert.equal(lowerFrontLift(1), 0);
    assert.equal(lowerFrontLift(3), 0);
    assert.ok(Number.isNaN(lowerFrontLift(Number.NaN)) || lowerFrontLift(Number.NaN) === 0);
  });
});

describe("lowerTailFromFront", () => {
  it("forms a front that does not round to 0 as front · fraction / a", () => {
    const logFront = Math.log(1e-300);
    assert.equal(lowerTailFromFront(logFront, 1.25, HALF), (Math.exp(logFront) * 1.25) / HALF);
    assert.equal(lowerTailFromFront(0, 1, 2), HALF);
  });

  it("divides a front that would round to 0 before forming it", () => {
    const logFront = LOG_HALF_SMALLEST - 0.1;
    assert.equal(Math.exp(logFront), 0);
    assert.equal(lowerTailFromFront(logFront, 1, 0.25), 2 * Number.MIN_VALUE);
  });

  it("passes 0, an endless front and NaN through", () => {
    assert.equal(lowerTailFromFront(Number.NEGATIVE_INFINITY, 1, HALF), 0);
    assert.equal(lowerTailFromFront(LOG_HALF_SMALLEST - 1, 0, HALF), 0);
    assert.ok(Number.isNaN(lowerTailFromFront(Number.NaN, 1, HALF)));
  });
});

const baseSeed = Number(process.env["BETA_SUBNORMAL_SEED"] ?? Date.now() % 1_000_000);

/** A shape below 1, the second shape, and a target multiple of the smallest double, from 0.1 to 1e6. */
function drawCase(random: Random): { a: number; b: number; target: number } {
  return { a: 0.01 + 0.98 * random(), b: 10 ** (-2 + 5 * random()), target: 10 ** (-1 + 7 * random()) };
}

/** ln x whose leading term x^a / (a·B(a, b)), the answer to relative O(x), is `target` smallest doubles. */
const logXFor = (target: number, a: number, b: number): number => (Math.log(target) + Math.log(Number.MIN_VALUE) + Math.log(a) + logBeta(a, b)) / a;

describe(`generated shapes (seed ${baseSeed}; rerun with BETA_SUBNORMAL_SEED=${baseSeed})`, () => {
  it("agree with the series' leading term", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const { a, b, target } = drawCase(random);
      const logX = logXFor(target, a, b);
      const leading = Math.exp(a * logX - Math.log(a) - logBeta(a, b) - Math.log(Number.MIN_VALUE));
      // The leading term's own rounding is that of ln x times a, a few hundred ulps of the exponent.
      const answer = regularizedBetaFromLogs(logX, 0, a, b);
      assertSubnormal(answer, leading, `seed ${baseSeed}: a = ${a}, b = ${b}, target ${target}`);
    });
  });

  it("never fall as x grows", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const { a, b, target } = drawCase(random);
      const logX = logXFor(target, a, b);
      const [lower, upper] = [logX, logX + 0.01].map((value) => regularizedBetaFromLogs(value, 0, a, b));
      assert.ok(lower <= upper, `seed ${baseSeed}: a = ${a}, b = ${b}, ln x = ${logX}`);
    });
  });
});
