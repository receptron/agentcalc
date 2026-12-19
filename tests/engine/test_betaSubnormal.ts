// The incomplete beta where its answer is a subnormal double (#141): a front x^a (1−x)^b / B(a, b) below the
// doubles is still lifted by 1/a and by the fraction, a front between half the smallest double and the smallest
// rounds up to it, and a caller's scale is applied before the answer is rounded.
// Reference multiples of the smallest double come from mpmath (tests/tools/generate_beta_subnormal_reference.py).
// Generated cases print their seed; rerun one with BETA_SUBNORMAL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valuesOf } from "./formulaColumns.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { closeTo } from "./closeness.ts";
import { referenceCases } from "./referenceFixture.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import { studentTwoTail, studentUpperTail } from "../../src/engine/functions/distribution-math.ts";
import { LOG_HALF_SMALLEST, lowerAnswerLift, lowerFrontLift, lowerTailFromFront } from "../../src/engine/functions/beta-lower-front-math.ts";
import { logBeta, regularizedBetaFromLogs } from "../../src/engine/functions/special-functions.ts";

// The answer's own error, relative, on top of the half a subnormal its rounding may take.
const RELATIVE_TOLERANCE = 1e-12;
const HALF = 0.5;
const TRIALS = 400;
const SMALLEST_NORMAL = 2 ** -1022;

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

  it("keeps the upper side's threshold, where its fraction would overflow", () => {
    assert.deepEqual(valuesOf(["=BETA.DIST(7.514E-306,1,1E308,TRUE)"]), [1]);
  });

  it("lifts a subnormal front by a tiny first shape into a normal answer", () => {
    // I_x(a, b) → b/(a + b) as both shapes go to 0.
    closeTo(Number(formulaValue("=BETA.DIST(0.25,5E-324,5E-324,TRUE)")), HALF, 1e-12, "a = b = the smallest double");
    closeTo(Number(formulaValue("=BETA.DIST(0.25,1.5E-323,1.5E-323,TRUE)")), HALF, 1e-12, "a = b = 3 smallest doubles");
  });

  it("never answers above 1 when a tiny first shape magnifies ln front's rounding", () => {
    // I_x(a, 1) = x^a, just below 1 for a tiny a.
    const formula = "=BETA.DIST(0.25,2E-323,1,TRUE)";
    assert.equal(formulaValue(formula), 1);
    assert.equal(formulaValue(`${formula}>1`), false);
    // The helper itself on both paths: e^ln(a) / a, a subnormal front and a normal one, each rounds past 1 uncapped.
    assert.equal(lowerTailFromFront(Math.log(2e-323), 1, 2e-323), 1);
    assert.equal(lowerTailFromFront(Math.log(1e-300), 1, 1e-300), 1);
  });

  it("divides a normal front by a once, as main did, where the answer is subnormal", () => {
    // x^13 is 571726910392962.89855 smallest doubles by exact power; scaling the quotient back rounded it twice.
    assert.equal(formulaValue("=BETA.DIST(1.842720570460944E-24,13,1,TRUE)"), 571726910392963 * Number.MIN_VALUE);
  });

  it("still answers 0 far below the doubles and 1 on the upper side", () => {
    assert.equal(regularizedBetaFromLogs(-1e6, 0, HALF, 3), 0);
    // Both shapes near the largest number, x well below the mean a/(a + b) in standard deviations: the fraction's
    // bound is vast there and the fraction overflows, so the front alone decides.
    assert.equal(regularizedBetaFromLogs(-328.49670574069023, -Math.exp(-328.49670574069023), 5.9320131990337644e165, 1.6968693788629025e308), 0);
    assert.equal(regularizedBetaFromLogs(-1e-300, Math.log(1e-300), 3, HALF), 1);
  });
});

describe("lowerFrontLift and lowerAnswerLift", () => {
  it("is −ln a below a shape of 1 and 0 from 1 up", () => {
    assert.equal(lowerFrontLift(HALF), Math.LN2);
    assert.equal(lowerFrontLift(1), 0);
    assert.equal(lowerFrontLift(3), 0);
  });

  it("adds the fraction's bound, −max(1, b)·ln(1 − x)", () => {
    const logComplement = Math.log1p(-0.42);
    assert.equal(lowerAnswerLift(logComplement, 1, Number.MIN_VALUE), -logComplement);
    assert.equal(lowerAnswerLift(logComplement, HALF, 3), Math.LN2 - 3 * logComplement);
    assert.equal(lowerAnswerLift(0, 2, 5), 0);
    assert.ok(Number.isNaN(lowerAnswerLift(Number.NaN, 1, 1)));
  });

  it("bounds the answer above its front", () => {
    [
      [0.42, 1, 1e-6],
      [0.6, 0.3, 0.2],
      [0.01, 4, 50],
      [0.3, 100, 1e-3],
    ].forEach(([x, a, b]) => {
      const [logX, logComplement] = [Math.log(x), Math.log1p(-x)];
      const logFront = a * logX + b * logComplement - logBeta(a, b);
      const answer = regularizedBetaFromLogs(logX, logComplement, a, b);
      assert.ok(Math.log(answer) <= logFront + lowerAnswerLift(logComplement, a, b) + 1e-12, `x = ${x}, a = ${a}, b = ${b}`);
    });
  });
});

describe("a caller's scale, applied before a subnormal answer is rounded", () => {
  it("rounds the t tails once", () => {
    // P(T > t) → 3/t⁴ at ν = 4: 0.658 smallest doubles one-tailed, 1.317 two-tailed, so the smallest double for both.
    assert.deepEqual(valuesOf(["=T.DIST.RT(9.8E80,4)", "=T.DIST.2T(9.8E80,4)"]), [Number.MIN_VALUE, Number.MIN_VALUE]);
  });

  it("is the same as scaling afterwards wherever the lower front and the answer are normal doubles", () => {
    [
      [Math.log(0.3), Math.log1p(-0.3), 2, 0.5],
      [Math.log(0.9), Math.log1p(-0.9), 2, 0.5],
      [-700, -Math.exp(-700), HALF, 0.5],
      // The tiny-second-shape expansion, the tiny-first-shape one, Temme's expansion near the mean, the power series.
      [Math.log(0.99), Math.log(0.01), 2, 1e-10],
      [Math.log(1e-300), Math.log1p(-1e-300), 1e-300, 2],
      [Math.log(0.5), Math.log(0.5), 1e6, 1e6],
      [Math.log1p(-1e-6), Math.log(1e-6), 3, 1e5],
    ].forEach(([logX, logComplement, a, b]) => {
      assert.equal(regularizedBetaFromLogs(logX, logComplement, a, b, HALF), HALF * regularizedBetaFromLogs(logX, logComplement, a, b));
    });
    assert.equal(regularizedBetaFromLogs(0, Number.NEGATIVE_INFINITY, 2, 3, HALF), HALF);
    assert.equal(regularizedBetaFromLogs(-1e-300, Math.log(1e-300), 3, HALF, HALF), HALF);
    // Far above the mean with large shapes, where the upper side's front vanishes.
    [1e6, 1e300].forEach((shape) => assert.equal(regularizedBetaFromLogs(Math.log(0.9), Math.log(0.1), shape, shape, HALF), HALF));
    assert.equal(regularizedBetaFromLogs(Number.NEGATIVE_INFINITY, 0, 2, 3, HALF), 0);
  });

  it("keeps a scaled subnormal answer that scaling afterwards would round to 0", () => {
    const logX = Math.log(4) - 2 * Math.log(9.8e80);
    assert.equal(HALF * regularizedBetaFromLogs(logX, 0, 2, 0.5), 0);
    assert.equal(regularizedBetaFromLogs(logX, 0, 2, 0.5, HALF), Number.MIN_VALUE);
  });
});

describe("regularizedBetaFromLogs against I_x(1, b) = 1 − (1 − x)^b", () => {
  it("lifts a front by the fraction at a tiny second shape", () => {
    // b·(−ln 0.58) is that many smallest doubles at b the smallest double: the fraction, not 1/a, lifts it to one.
    assert.equal(regularizedBetaFromLogs(Math.log(0.42), Math.log1p(-0.42), 1, Number.MIN_VALUE), Number.MIN_VALUE);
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

  it("keeps the quotient normal too, so a large a does not round it twice", () => {
    // e^−708.49 / 4 is 1025316315376795.24 smallest doubles by mpmath; the front alone needs only k = 1.
    assert.equal(lowerTailFromFront(-708.49, 1, 4), 1025316315376795 * Number.MIN_VALUE);
  });

  it("rounds once even when the front is more than 2^1022 below the normal doubles", () => {
    // I_x(a, 1) = x^a; at this a the front, a · x^a, is far below where one power of 2 could bring it.
    const a = 5e-306;
    [
      [0.49, 0],
      [0.51, 1],
      [3.7, 4],
      [1000.2, 1000],
    ].forEach(([units, expected]) => {
      const logX = (Math.log(units) + Math.log(Number.MIN_VALUE)) / a;
      assert.equal(regularizedBetaFromLogs(logX, 0, a, 1), expected * Number.MIN_VALUE, `${units} smallest doubles`);
    });
    // x^a is 0.5005 smallest doubles: a front formed on the subnormals' grid would round it to 0.
    assert.equal(regularizedBetaFromLogs(-1.4902644392032161e308, 0, a, 1), Number.MIN_VALUE);
  });

  it("divides a subnormal front, formed larger, by a taken as much larger, so the division rounds once", () => {
    // e^−709.6245479197241 / 13.861295707989484 is 95145034933198.52 smallest doubles by mpmath; scaling the
    // quotient back afterwards rounded it twice, to …198.
    assert.equal(lowerTailFromFront(-709.6245479197241, 1, 13.861295707989484), 95145034933199 * Number.MIN_VALUE);
  });

  it("keeps a front in the lowest normal binade whole when the scale would halve it into the subnormals", () => {
    // Halved by the scale and divided by ½, the answer is the front itself; the second is one the split ln 2 would round differently.
    [-708.3964185322641 + 3 * 2 ** -27, -708.3963804091692].forEach((logFront) => {
      assert.equal(lowerTailFromFront(logFront, 1, HALF, HALF), Math.exp(logFront));
    });
  });

  it("keeps a normal front's last bits where only the answer is subnormal", () => {
    // e^logFront · scale is exact and 2^-shift a normal double, so their product is the answer rounded once from the
    // same front; routing any power of 2 through ln front would round its last bits away.
    [-1.5 - 2 ** -52, -7.25 - 2 ** -50, -33.3].forEach((logFront) => {
      [1020, 1022].forEach((shift) => {
        [HALF, 1].forEach((scale) => {
          const roundedOnce = Math.exp(logFront) * scale * 2 ** -shift;
          assert.equal(lowerTailFromFront(logFront, 1, 2 ** shift, scale), roundedOnce, `ln front ${logFront}, a = 2^${shift}`);
        });
      });
    });
  });

  it("takes a front more than 2^1022 below the normal doubles, and a with it, in two steps", () => {
    const logFront = -1480;
    const units = Math.exp(logFront - Math.log(Number.MIN_VALUE) - Math.log(Number.MIN_VALUE));
    const answer = lowerTailFromFront(logFront, 1, Number.MIN_VALUE) / Number.MIN_VALUE;
    assert.ok(Math.abs(answer - units) <= HALF, `${answer} smallest doubles, expected ${units}`);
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

  it("match 1 − (1 − x)^b at a tiny second shape, where the fraction lifts the front", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const units = 10 ** (6 * random());
      const x = 0.01 + 0.59 * random();
      const answer = regularizedBetaFromLogs(Math.log(x), Math.log1p(-x), 1, units * Number.MIN_VALUE);
      assertSubnormal(answer, Math.round(units) * -Math.log1p(-x), `seed ${baseSeed}: b = ${Math.round(units)} smallest, x = ${x}`);
    });
  });

  it("scaled by ½, agree with half the series' leading term", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const { a, b, target } = drawCase(random);
      const logX = logXFor(target, a, b);
      const leading = Math.exp(a * logX - Math.log(a) - logBeta(a, b) - Math.log(Number.MIN_VALUE));
      assertSubnormal(regularizedBetaFromLogs(logX, 0, a, b, HALF), HALF * leading, `seed ${baseSeed}: a = ${a}, b = ${b}, target ${target}`);
    });
  });

  it("give a two-tailed t equal to twice the one tail wherever that tail is a normal double", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const t = 10 ** (-2 + 200 * random());
      const df = 10 ** (-1 + 5 * random());
      const oneTail = studentUpperTail(t, df);
      if (oneTail < SMALLEST_NORMAL) return;
      assert.equal(studentTwoTail(t, df), 2 * oneTail, `seed ${baseSeed}: t = ${t}, df = ${df}`);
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

describe(`generated larger first shapes (seed ${baseSeed}; rerun with BETA_SUBNORMAL_SEED=${baseSeed})`, () => {
  it("agree with the series' leading term at a first shape from 1 to 10, where the quotient needs scaling too", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const { b, target } = drawCase(random);
      // Up to 10, x stays far below the doubles' unit, so the leading term is the answer.
      const a = 1 + 9 * random();
      const logX = logXFor(target, a, b);
      const leading = Math.exp(a * logX - Math.log(a) - logBeta(a, b) - Math.log(Number.MIN_VALUE));
      assertSubnormal(regularizedBetaFromLogs(logX, 0, a, b), leading, `seed ${baseSeed}: a = ${a}, b = ${b}, target ${target}`);
    });
  });
});
