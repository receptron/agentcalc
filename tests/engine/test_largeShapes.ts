// The incomplete gamma and beta for large shapes near the mean (#349): Temme's asymptotic expansions, where
// the series and continued fractions lost digits (or the sign). Reference values are 40-digit quadratures.
// The generated checks look at what must hold whatever the reference: P + Q = 1, the beta's symmetry, and no
// step where the region changes. Rerun with LARGE_SHAPES_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { log1pmx } from "../../src/engine/functions/log1pmx.ts";
import { exactLambda } from "../../src/engine/functions/exactLambda.ts";
import { isNearMean } from "../../src/engine/functions/largeShapeGamma.ts";
import { regularizedBetaFromLogs, regularizedGammaLower, regularizedGammaUpper } from "../../src/engine/functions/special-functions.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";
import { closeTo } from "./closeness.ts";

const ISSUE_TOLERANCE = 1e-14;
const formula = (text: string): number => Number(formulaValue(text));

describe("the issue's formulas", () => {
  it("answer just above one half, as a symmetric or near-symmetric distribution does", () => {
    closeTo(formula("=BINOM.DIST(5E11,1E12,0.5,TRUE)"), 0.5000003989422804, ISSUE_TOLERANCE, "BINOM 1e12");
    closeTo(formula("=BINOM.DIST(5E9,1E10,0.5,TRUE)"), 0.5000039894228039, ISSUE_TOLERANCE, "BINOM 1e10");
    closeTo(formula("=BETA.DIST(0.5,1E9,1E9,TRUE)"), 0.5, ISSUE_TOLERANCE, "BETA symmetric");
    closeTo(formula("=F.DIST(1,1E10,1E10,TRUE)"), 0.5, ISSUE_TOLERANCE, "F symmetric");
    closeTo(formula("=CHISQ.DIST(1E10,1E10,TRUE)"), 0.5000018806319452, ISSUE_TOLERANCE, "CHISQ");
    closeTo(formula("=GAMMA.DIST(1E12,1E12,1,TRUE)"), 0.5000001329807602, ISSUE_TOLERANCE, "GAMMA");
    closeTo(formula("=POISSON.DIST(1E12,1E12,TRUE)"), 0.5000002659615203, ISSUE_TOLERANCE, "POISSON");
  });

  it("and away from the middle", () => {
    closeTo(formula("=GAMMA.DIST(1E6,1E6,1,TRUE)"), 0.5001329807608725, ISSUE_TOLERANCE, "GAMMA 1e6");
    closeTo(formula("=BETA.DIST(0.4995,1E6,1E6,TRUE)"), 0.07864957758090163, 1e-12, "BETA 1e6 off the mean");
  });
});

describe("shapes near the largest number", () => {
  it("answer one half at the mean, with nothing overflowing", () => {
    [1e300, 1e308, 1.7e308].forEach((a) => {
      closeTo(regularizedGammaLower(a, a), 0.5, ISSUE_TOLERANCE, `gamma ${a}`);
      closeTo(regularizedGammaUpper(a, a), 0.5, ISSUE_TOLERANCE, `gamma upper ${a}`);
      closeTo(regularizedBetaFromLogs(Math.log(0.5), Math.log(0.5), a, a), 0.5, ISSUE_TOLERANCE, `beta ${a}`);
    });
    closeTo(formula("=BINOM.DIST(5E307,1E308,0.5,TRUE)"), 0.5, ISSUE_TOLERANCE, "BINOM 1e308");
  });

  it("and the gamma's region does not take a point that is no number", () => {
    assert.equal(isNearMean(1e6, Number.NaN), false);
    assert.equal(isNearMean(1e6, Number.POSITIVE_INFINITY), false);
  });
});

describe("log1pmx", () => {
  it("keeps the digits of ln(1 + x) − x near 0 and matches it away from 0", () => {
    closeTo(log1pmx(1e-10), -5e-21 + 1e-30 / 3, 1e-15, "1e-10");
    closeTo(log1pmx(-0.5), Math.log(0.5) + 0.5, 1e-15, "-0.5");
    closeTo(log1pmx(3), Math.log(4) - 3, 1e-15, "3");
  });
});

describe("exactLambda", () => {
  it("is a − (a + b)·x without the product's rounding", () => {
    assert.equal(exactLambda(3, 5, 0.25, 0.75), 1);
    assert.equal(exactLambda(1e12, 1e12, 0.5, 0.5), 0);
    assert.equal(exactLambda(1e15 + 1, 1e15, 0.5, 0.5), 0.5);
    assert.equal(exactLambda(1e308, 1e308, 0.5, 0.5), 0);
    assert.equal(exactLambda(1.5e308, 1e308, 0.5, 0.5), 2.5e307);
  });
});

const baseSeed = Number(process.env["LARGE_SHAPES_SEED"] ?? Date.now() % 1_000_000);
const CASES = 300;
const CONSISTENCY = 1e-13;
// A step this small changes the true value by far less than the tolerance, so only a jump between methods shows.
// The series on the far side keeps its front factor e^(a ln x − x − ln Γ(a)) to about a ulps, so the tolerance grows with a.
const EDGE_STEP = 1e-15;
const EDGE_TOLERANCE_PER_SHAPE = 1e-14;
const EDGE_TOLERANCE_FLOOR = 1e-11;
const NORMAL_FLOOR = 1e-300;

// The region's edges are found by bisection on isNearMean, so the check follows wherever the region is drawn.
const EDGE_SEARCH_SPAN = 10;
const BISECTION_STEPS = 200;

/** The x between the mean a and `far` where isNearMean(a, x) changes (far itself when it never does). */
function regionEdge(a: number, far: number): number {
  const bracket = { inside: a, outside: far };
  if (isNearMean(a, far)) return far;
  for (let step = 0; step < BISECTION_STEPS; step += 1) {
    const middle = (bracket.inside + bracket.outside) / 2;
    if (middle === bracket.inside || middle === bracket.outside) break;
    if (isNearMean(a, middle)) bracket.inside = middle;
    else bracket.outside = middle;
  }
  return bracket.outside;
}

describe(`generated large shapes (seed ${baseSeed})`, () => {
  it("P + Q = 1, and the beta's I_x(a, b) + I_(1−x)(b, a) = 1", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const a = 10 ** (1 + 12 * random());
      const x = a + (12 * random() - 6) * Math.sqrt(a);
      if (x > 0) closeTo(regularizedGammaUpper(a, x) + regularizedGammaLower(a, x), 1, CONSISTENCY, `seed ${baseSeed}: gamma ${a}, ${x}`);
      const b = a * 10 ** (2 * random() - 1);
      const mean = a / (a + b);
      const point = mean + (12 * random() - 6) * Math.sqrt((a * b) / ((a + b) ** 2 * (a + b + 1)));
      if (point <= 0 || point >= 1) return;
      const sum = regularizedBetaFromLogs(Math.log(point), Math.log1p(-point), a, b) + regularizedBetaFromLogs(Math.log1p(-point), Math.log(point), b, a);
      closeTo(sum, 1, CONSISTENCY, `seed ${baseSeed}: beta ${a}, ${b}, ${point}`);
    });
  });

  it("no step where the gamma's region changes", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: CASES }).forEach(() => {
      const a = 10 ** (1.5 + 3 * random());
      [regionEdge(a, a / EDGE_SEARCH_SPAN), regionEdge(a, a * EDGE_SEARCH_SPAN)].forEach((edge) => {
        const [below, above] = [edge * (1 - EDGE_STEP), edge * (1 + EDGE_STEP)];
        if (below < 1 || isNearMean(a, below) === isNearMean(a, above)) return;
        // The smaller tail carries the digits (the other rounds to 1); past the mean that is Q.
        const tail = edge < a ? regularizedGammaLower : regularizedGammaUpper;
        // Far enough out the answer is a subnormal double, which has no digits to compare.
        if (tail(a, below) < NORMAL_FLOOR) return;
        closeTo(tail(a, above), tail(a, below), Math.max(EDGE_TOLERANCE_FLOOR, a * EDGE_TOLERANCE_PER_SHAPE), `seed ${baseSeed + 1}: a ${a} at ${edge}`);
      });
    });
  });
});
