// The incomplete beta's front for two large shapes (#200): x^a (1 − x)^b / B(a, b) in TOMS 708's deviance form, whose
// terms do not cancel, instead of a·ln x + b·ln(1 − x) − ln B(a, b), which keeps only a few ulps of its largest term.
// Reference answers come from tests/tools/generate_beta_large_shape_front_reference.py (exact binomial sums, mpmath).
// Generated cases print their seed; rerun one with BETA_FRONT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { closeTo } from "./closeness.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import { stirlingLogFront, takesStirlingFront } from "../../src/engine/functions/beta-front-math.ts";
import { exactLambda } from "../../src/engine/functions/exactLambda.ts";
import { logBeta, regularizedBetaFromLogs, stirlingCorrection } from "../../src/engine/functions/special-functions.ts";

// An answer carries a few ulps of its front's logarithm; the inputs' own rounded logarithms move a near-mean answer
// by its condition number besides.
const ANSWER_ULPS = 64;
// Past the turning point the series answers 1 − (a small upper part): its front's few ulps shrink with that part.
const SERIES_ULPS = 4;
// A front against mpmath's: a few ulps of each term it is summed from.
const FRONT_ROUNDING = 8 * Number.EPSILON;
// Both forms' terms to a few ulps each, and the inputs: λ comes from one of x and 1 − x, the direct form reads both logarithms.
const AGREEMENT_ROUNDING = 16 * Number.EPSILON;
const TRIALS = 2000;
const SMALLEST_SHAPE = 10;
const LARGEST_SHAPE = 1e12;
// 1 − x is drawn within e^±3 of the mean's.
const MEAN_SPREAD = 6;
const NEAREST_ONE = 1 - 1e-12;
const HALF = 0.5;
// P(Binomial(1e16, 5.872e-14) ≤ 568) at 60 digits, an exact sum of positive terms.
const ISSUE_EXAMPLE = 0.22096593760326894;
// ln B for two shapes from 10 against mpmath's: a few ulps of ln B itself, not of the ln Γ(p) its terms once cancelled from.
const LOG_BETA_ULPS = 4;

interface AnswerCase {
  logX: number;
  logComplement: number;
  a: number;
  b: number;
  expected: number;
}

interface LogBetaCase {
  a: number;
  b: number;
  value: number;
}

interface FrontCase {
  logX: number;
  logComplement: number;
  a: number;
  b: number;
  logFront: number;
}

const isAnswerCase = (value: unknown): value is AnswerCase =>
  typeof value === "object" && value !== null && ["logX", "logComplement", "a", "b", "expected"].every((key) => typeof Reflect.get(value, key) === "number");
const isLogBetaCase = (value: unknown): value is LogBetaCase =>
  typeof value === "object" && value !== null && ["a", "b", "value"].every((key) => typeof Reflect.get(value, key) === "number");
const isFrontCase = (value: unknown): value is FrontCase =>
  typeof value === "object" && value !== null && ["logX", "logComplement", "a", "b", "logFront"].every((key) => typeof Reflect.get(value, key) === "number");

const answerTolerance = (expected: number): number => ANSWER_ULPS * Number.EPSILON * (1 + Math.abs(Math.log(expected)));
const remaindersOf = (a: number, b: number): number => stirlingCorrection(a) + stirlingCorrection(b) - stirlingCorrection(a + b);
const roundingOf = (parts: readonly number[], perTerm: number): number => parts.reduce((sum, part) => sum + perTerm * Math.abs(part), 0);

/** The deviance front as the engine forms it, from the logarithms a caller passes. */
function frontAt(logX: number, logComplement: number, a: number, b: number): { log: number; parts: readonly number[] } {
  const lambda = exactLambda(a, b, Math.exp(logX), Math.exp(logComplement));
  return stirlingLogFront({ logX, logComplement, a, b, lambda, remainders: remaindersOf(a, b) });
}

/** How far the front moves as e^(ln x) or e^(ln(1 − x)) rounds: λ by (a + b) times that, the front by its slope in λ. */
function inputRounding(logX: number, logComplement: number, a: number, b: number): number {
  const lambda = exactLambda(a, b, Math.exp(logX), Math.exp(logComplement));
  const slope = Math.abs(lambda / (lambda - a)) + Math.abs(lambda / (lambda + b));
  return Number.EPSILON * (a + b) * Math.exp(Math.min(logX, logComplement)) * slope;
}

describe("takesStirlingFront", () => {
  it("takes two shapes from 10 up, however large", () => {
    assert.equal(takesStirlingFront(10, 10), true);
    assert.equal(takesStirlingFront(1e308, 10), true);
    assert.equal(takesStirlingFront(10, 1e308), true);
  });

  it("leaves a shape below 10, and NaN, to the direct form", () => {
    assert.equal(takesStirlingFront(9.99, 1e6), false);
    assert.equal(takesStirlingFront(1e6, 9.99), false);
    assert.equal(takesStirlingFront(HALF, HALF), false);
    assert.equal(takesStirlingFront(Number.NaN, 20), false);
    assert.equal(takesStirlingFront(20, Number.NaN), false);
  });
});

describe("logBeta with two shapes from 10 (fixtures/log-beta-large-shapes-reference.json)", () => {
  it("is mpmath's ln B to a few ulps of itself, either way round", () => {
    referenceCases("log-beta-large-shapes-reference.json", isLogBetaCase).forEach(({ a, b, value }) => {
      closeTo(logBeta(a, b), value, LOG_BETA_ULPS * Number.EPSILON, `ln B(${a}, ${b})`);
      closeTo(logBeta(b, a), value, LOG_BETA_ULPS * Number.EPSILON, `ln B(${b}, ${a})`);
    });
  });
});

describe("stirlingLogFront (fixtures/beta-front-log-reference.json)", () => {
  it("is mpmath's ln front at the mean, near it, and far on either side", () => {
    referenceCases("beta-front-log-reference.json", isFrontCase).forEach(({ logX, logComplement, a, b, logFront }) => {
      const front = frontAt(logX, logComplement, a, b);
      const label = `ln front(${a}, ${b}; ln x = ${logX})`;
      const bound = roundingOf(front.parts, FRONT_ROUNDING) + inputRounding(logX, logComplement, a, b);
      assert.ok(Math.abs(front.log - logFront) <= bound, `${label}: ${front.log} vs ${logFront}`);
    });
  });

  it("is NaN for a NaN distance from the mean", () => {
    assert.ok(Number.isNaN(stirlingLogFront({ logX: Math.log(HALF), logComplement: Math.log(HALF), a: 20, b: 20, lambda: Number.NaN, remainders: 0 }).log));
  });

  it("is NaN for a NaN logarithm at the mean, where λ reads neither", () => {
    assert.ok(Number.isNaN(stirlingLogFront({ logX: Number.NaN, logComplement: Math.log(HALF), a: 20, b: 20, lambda: 0, remainders: 0 }).log));
    assert.ok(Number.isNaN(stirlingLogFront({ logX: Math.log(HALF), logComplement: Number.NaN, a: 20, b: 20, lambda: 0, remainders: 0 }).log));
  });

  it("leaves the answer NaN for a NaN logarithm on either side, past and before the turning point", () => {
    assert.ok(Number.isNaN(regularizedBetaFromLogs(Number.NaN, Math.log(0.0001), 10000, 100)));
    assert.ok(Number.isNaN(regularizedBetaFromLogs(Math.log1p(-0.0001), Number.NaN, 10000, 100)));
    assert.ok(Number.isNaN(regularizedBetaFromLogs(Number.NaN, Math.log(0.3), 50, 80)));
    assert.ok(Number.isNaN(regularizedBetaFromLogs(Math.log(0.3), Number.NaN, 50, 80)));
  });

  // A turn within √ε of 1 reads the side from 1 − x, except for a NaN logarithm: there the underflowed front keeps
  // main's answer, 0 below the turn and 1 past it.
  it("keeps main's underflow answer for a NaN logarithm beside a turn within √ε of 1", () => {
    assert.equal(regularizedBetaFromLogs(Math.log(0.25), Number.NaN, 1e12, 100), 0);
    assert.equal(regularizedBetaFromLogs(Number.NaN, Math.log(0.75), 1e12, 100), 1);
  });
});

describe("the incomplete beta with two large shapes (fixtures/beta-large-shape-front-reference.json)", () => {
  it("matches exact binomial sums at the mean, near it and far on either side", () => {
    referenceCases("beta-large-shape-front-reference.json", isAnswerCase).forEach(({ logX, logComplement, a, b, expected }) =>
      closeTo(regularizedBetaFromLogs(logX, logComplement, a, b), expected, answerTolerance(expected), `I(ln x = ${logX}; ${a}, ${b})`),
    );
  });

  it("keeps the power series past the turning point to a few ulps (fixtures/beta-series-front-reference.json)", () => {
    referenceCases("beta-series-front-reference.json", isAnswerCase).forEach(({ logX, logComplement, a, b, expected }) =>
      closeTo(regularizedBetaFromLogs(logX, logComplement, a, b), expected, SERIES_ULPS * Number.EPSILON, `I(ln x = ${logX}; ${a}, ${b})`),
    );
  });

  it("answers the issue's first example, off by much more before", () => {
    const value = formulaValue("=BINOM.DIST(568,1E16,5.872E-14,TRUE)");
    assert.equal(typeof value, "number");
    closeTo(Number(value), ISSUE_EXAMPLE, answerTolerance(ISSUE_EXAMPLE), "BINOM.DIST(568, 1e16, 5.872e-14)");
  });
});

const baseSeed = Number(process.env["BETA_FRONT_SEED"] ?? Date.now() % 1_000_000);
const logUniform = (random: Random, low: number, high: number): number => Math.exp(Math.log(low) + random() * (Math.log(high) - Math.log(low)));

/** ln x and ln(1 − x) as a caller forms them, from whichever of x and 1 − x is the smaller. */
const logsFor = (complement: number): [number, number] =>
  complement <= HALF ? [Math.log1p(-complement), Math.log(complement)] : [Math.log(1 - complement), Math.log1p(-(1 - complement))];

describe(`generated large shapes (seed ${baseSeed}; rerun with BETA_FRONT_SEED=${baseSeed})`, () => {
  it("the deviance front is the direct one, within the rounding of both", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const a = logUniform(random, SMALLEST_SHAPE, LARGEST_SHAPE);
      const b = logUniform(random, SMALLEST_SHAPE, LARGEST_SHAPE);
      const complement = Math.min((b / (a + b)) * Math.exp((random() - HALF) * MEAN_SPREAD), NEAREST_ONE);
      const [logX, logComplement] = logsFor(complement);
      const front = frontAt(logX, logComplement, a, b);
      const directParts = [a * logX, b * logComplement, -logBeta(a, b)];
      const direct = directParts.reduce((sum, part) => sum + part, 0);
      const bound = roundingOf([...directParts, ...front.parts], AGREEMENT_ROUNDING);
      assert.ok(Math.abs(front.log - direct) <= bound, `seed ${baseSeed}: a = ${a}, b = ${b}, 1 − x = ${complement}: ${front.log} vs ${direct}`);
    });
  });
});
