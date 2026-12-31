// BAYES.BINOMIAL, BAYES.POISSON, BAYES.NORMAL and BAYES.ABTEST against scipy 1.18.1
// (tests/tools/generate_bayes_reference.py), their argument rules, and generated properties.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { doubleStepsBetween } from "./doubleSteps.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials, pick } from "./seededRandom.ts";
import { EXACT_TERMS, expectedLossOfB, liftInterval, probabilityBBetter, quadratureBBeatsA } from "../../src/engine/functions/ab-test-math.ts";
import { LARGE_COUNT_QUADRATURE } from "../../src/engine/functions/beta-quadrature-large-count-math.ts";
import { meanOf, ORDINARY_COUNT_QUADRATURE, type BetaShape } from "../../src/engine/functions/beta-quadrature-math.ts";
import { logBeta } from "../../src/engine/functions/special-functions.ts";
import { betaPosterior, betaShapes, gammaPosterior, normalPosterior, REFERENCE_NORMAL_PRIOR } from "../../src/engine/functions/conjugate-posterior-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { isLargeCount, LARGE_COUNT } from "../../src/engine/functions/large-count-math.ts";
import type { StoredCellValue } from "../../src/engine/types.ts";

// Closed forms and scipy's quantiles agree to rounding; the A/B answers are quadratures on both sides.
const RELATIVE_AGREEMENT = 1e-10;
const QUADRATURE_AGREEMENT = 1e-9;

// libm's exp and log differ by a few doubles between platforms; a few units of the smallest double are counted, not rounded.
const PLATFORM_STEPS = 8;
const COUNTED_SUBNORMAL_UNITS = 2 ** 10;
const matchesAcrossPlatforms = (found: unknown, expected: number): boolean => {
  if (Math.abs(expected) < COUNTED_SUBNORMAL_UNITS * Number.MIN_VALUE) return Object.is(found, expected);
  return typeof found === "number" && doubleStepsBetween(found, expected) <= PLATFORM_STEPS;
};

// Below this log a density is 0 as a double: exp underflows past about −745.
const DENSITY_SURELY_ZERO_LOG = -800;
const LIFT_LEVEL = 0.9;

interface ReferenceCase {
  formula: string;
  expected: number[];
  data?: number[][];
}

const isNumberRows = (value: unknown): value is number[][] =>
  Array.isArray(value) && value.every((row) => Array.isArray(row) && row.every((cell) => typeof cell === "number"));

const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((entry) => typeof entry === "number");

const isReferenceCase = (value: unknown): value is ReferenceCase => {
  if (!isObject(value)) return false;
  const [formula, expected, data] = ["formula", "expected", "data"].map((key) => Reflect.get(value, key));
  return typeof formula === "string" && isNumbers(expected) && (data === undefined || isNumberRows(data));
};

const answers = (formula: string, data: StoredCellValue[][] = [[0]]): unknown[] => spilledBeside(formula, data).flat();
const close = (found: unknown, expected: number, tolerance: number): boolean =>
  typeof found === "number" && Math.abs(found - expected) <= tolerance * Math.max(Math.abs(expected), Number.MIN_VALUE);

describe("BAYES functions against scipy", () => {
  referenceCases("bayes-reference.json", isReferenceCase).forEach(({ formula, expected, data }) => {
    it(formula, () => {
      const found = answers(formula, data);
      const tolerance = formula.startsWith("=BAYES.ABTEST") ? QUADRATURE_AGREEMENT : RELATIVE_AGREEMENT;
      assert.equal(found.length, expected.length);
      expected.forEach((value, index) => assert.ok(close(found[index], value, tolerance), `${index}: ${String(found[index])} vs ${value}`));
    });
  });
});

describe("BAYES argument rules", () => {
  const cases: [string, unknown[]][] = [
    ["=BAYES.BINOMIAL(5, 4)", ["#NUM!"]],
    ["=BAYES.BINOMIAL(-1, 4)", ["#NUM!"]],
    ["=BAYES.BINOMIAL(1.5, 4)", ["#NUM!"]],
    ["=BAYES.BINOMIAL(1, 4.5)", ["#NUM!"]],
    ["=BAYES.BINOMIAL(1, 4, 0)", ["#NUM!"]],
    ["=BAYES.BINOMIAL(1, 4, 1, -2)", ["#NUM!"]],
    ["=BAYES.BINOMIAL(1, 4, 1, 1, 1)", ["#NUM!"]],
    ["=BAYES.BINOMIAL(1, 4, 1, 1, 0)", ["#NUM!"]],
    ['=BAYES.BINOMIAL("x", 4)', ["#VALUE!"]],
    ["=BAYES.BINOMIAL(1/0, 4)", ["#DIV/0!"]],
    ["=BAYES.POISSON(3, -1)", ["#NUM!"]],
    ["=BAYES.POISSON(3, 0)", ["#NUM!"]],
    ["=BAYES.POISSON(2.5, 1)", ["#NUM!"]],
    ["=BAYES.POISSON(3, 1, 1, 0)", ["#NUM!"]],
    ["=BAYES.POISSON(3, 1, 0, 1)", ["#NUM!"]],
    ["=BAYES.NORMAL(A1:A1)", ["#DIV/0!"]],
    ["=BAYES.NORMAL(A1:A1, 0, 0)", ["#NUM!"]],
    ["=BAYES.NORMAL(A1:A1, 0, 1, 1, 1, 1.5)", ["#NUM!"]],
    ["=BAYES.ABTEST(5, 4, 1, 4)", ["#NUM!"]],
    ['=BAYES.ABTEST(1, 4, 1, 4, 1, 1, "best")', ["#VALUE!"]],
    ['=BAYES.ABTEST(1, 4, 1, 4, 1, 1, "lift_interval", 0)', ["#NUM!"]],
    ["=BAYES.ABTEST(1, 4, 1, 4, 1, 0)", ["#NUM!"]],
  ];
  cases.forEach(([formula, expected]) => {
    it(formula, () => assert.deepEqual(answers(formula, [[3]]), expected));
  });

  it("a flat Poisson prior with an exposure, and equal arms, are well defined", () => {
    assert.deepEqual(answers("=BAYES.POISSON(0, 2)").slice(0, 3), [1, 2, 0.5]);
    assert.ok(close(answers("=BAYES.ABTEST(3, 10, 3, 10)")[0], 1 / 2, RELATIVE_AGREEMENT));
  });

  it("the normal update with no data leaves a proper prior as it is, and an improper one #DIV/0!", () => {
    // scipy 1.18.1: stats.t(4, loc=0, scale=sqrt(3/2)) and stats.t(6, loc=5, scale=sqrt(2/1.5)), ppf and isf of the tails.
    assert.deepEqual(answers("=BAYES.NORMAL(A1:A2, 0, 1, 2, 3)", [[""], ["x"]]).slice(0, 4), [0, 1, 2, 3]);
    const ends = [answers("=BAYES.NORMAL(A1:A2, 0, 1, 2, 3)", [[""], [""]]).slice(4), answers("=BAYES.NORMAL(A1, 5, 0.5, 3, 2, 0.9)", [[""]]).slice(4)];
    [
      [-3.400436903291279, 3.400436903291279],
      [2.7562086839210322, 7.243791316078967],
    ].forEach((expected, at) => expected.forEach((end, side) => assert.ok(close(ends[at]?.[side], end, RELATIVE_AGREEMENT), `${at} ${side}`)));
    assert.deepEqual(answers("=BAYES.NORMAL(A1:A2)", [[""], [""]]), ["#DIV/0!"]);
    assert.deepEqual(answers("=BAYES.NORMAL(A1:A2, 0, 1)", [[""], [""]]), ["#DIV/0!"]);
    const priorOnly = normalPosterior([], { mean: 0, kappa: 1, alpha: 2, beta: 3 }, 0.95);
    assert.ok(Array.isArray(priorOnly));
    assert.deepEqual(priorOnly.slice(0, 4), [0, 1, 2, 3]);
  });

  it("the normal update ignores text and blanks in the data", () => {
    assert.deepEqual(answers("=BAYES.NORMAL(A1:A4)", [[1], ["x"], [""], [3]]), answers("=BAYES.NORMAL(A1:A2)", [[1], [3]]));
  });
});

// The mean is third in the beta and gamma rows, first in the normal's; the interval's ends are last in each.
// Beta(α, 1) arms make −ln p exponential with rate α, so every answer has a closed form: the log ratio
// ln pB − ln pA is a difference of exponentials. Shapes below 1 put A's density's singularity at 0 to the test.
const HEAVY_TAILED_PRIORS = [0.02, 0.1, 0.3];
const HEAVY_TAILED_SUCCESSES: [number, number][] = [
  [0, 0],
  [1, 0],
  [0, 2],
];

/** The log ratio's p quantile for exponential rates rateA (of −ln pA) and rateB. */
function logRatioQuantile(rateA: number, rateB: number, p: number): number {
  const total = rateA + rateB;
  return p < rateA / total ? Math.log((p * total) / rateA) / rateB : -Math.log(((1 - p) * total) / rateB) / rateA;
}

const closedForms = (rateA: number, rateB: number, level: number): number[] => [
  rateB / (rateA + rateB),
  rateA / (rateA + rateB + 1) - rateB / (rateB + 1) + rateB / (rateA + rateB + 1),
  logRatioQuantile(rateA, rateB, (1 - level) / 2),
  logRatioQuantile(rateA, rateB, (1 + level) / 2),
];

describe("BAYES.ABTEST's quadrature probability", () => {
  it("stays a probability where its integrand is just below 1 and the sum rounds past it", () => {
    const [probability] = answers("=BAYES.ABTEST(0,2,2,2,1.5,2.220446049250313E-15)");
    assert.ok(typeof probability === "number" && probability <= 1, `${String(probability)}`);
  });
});

// Successes equal to trials leave Beta(1 + s, 1) arms under the flat prior; 2^53 lies between the two sizes.
const COUNTS_BELOW_2_53: [number, number][] = [
  [1e15, 1e15],
  [1e15, 3e15],
  [9e15, 9e15],
];
const COUNTS_PAST_2_53: [number, number][] = [
  [2e16, 2e16],
  [1e17, 2e17],
  [1e17, 1e17],
];

describe("BAYES.ABTEST with counts on each side of 2^53", () => {
  [...COUNTS_BELOW_2_53, ...COUNTS_PAST_2_53].forEach(([successesA, successesB]) => {
    const arms = `${successesA}, ${successesA}, ${successesB}, ${successesB}`;
    it(`BAYES.ABTEST(${arms}) is P(B > A) of its Beta(1 + s, 1) arms`, () => {
      const [probability] = closedForms(1 + successesA, 1 + successesB, LIFT_LEVEL);
      const [found] = answers(`=BAYES.ABTEST(${arms})`);
      assert.ok(close(found, probability ?? 0, QUADRATURE_AGREEMENT), `${String(found)}`);
    });
  });
});

// Beta(α, 3) arms with α past 2^53: α(1 − X) tends to Gamma(3), so P(B > A) = I_{r/(1+r)}(3, 3), which at r = α_B / α_A = 2
// is Σ_{j=3}^{5} C(5,j)(2/3)^j(1/3)^{5−j} = 64/81.
const BETA_THREE_ARMS_REFERENCE = 64 / 81;
const NEAR_2_53 = 9007199254740990;
interface PlacementCase {
  kind: string;
  arms: string;
  expected: number;
}
const isPlacementCase = (value: unknown): value is PlacementCase =>
  isObject(value) &&
  typeof Reflect.get(value, "kind") === "string" &&
  typeof Reflect.get(value, "arms") === "string" &&
  typeof Reflect.get(value, "expected") === "number";
// A count written as a sum or difference of doubles (`3.6E19-25500000000`), taken as the engine takes it.
const countOf = (text: string): number =>
  text
    .split(/(?<=\d)(?=[-+])/)
    .map(Number)
    .reduce((count, part) => count + part);
// Regenerate with `uv run tests/tools/generate_bayes_placement_reference.py`.
const PLACEMENT_REFERENCES = referenceCases("bayes-placement-reference.json", isPlacementCase);
const placementCases = (kind: string): PlacementCase[] => PLACEMENT_REFERENCES.filter((reference) => reference.kind === kind);
const NARROW_B = placementCases("narrowB")[0];
const LIFT_LOWER = placementCases("liftLower")[0];
// Where a posterior's spread spans few doubles' spacings, a double places x only to a fraction of it, which bounds the
// agreement; the counts past 2^53 here are such posteriors, and so is a large count below it.
const NARROW_AGREEMENT = 1e-6;

describe("BAYES.ABTEST where a density is narrower than a double's spacing", () => {
  it("answers equal arms 1/2 on either side of 2^53 with a prior β of 3", () => {
    [NEAR_2_53, 1e17].forEach((count) => {
      const [found] = answers(`=BAYES.ABTEST(${count},${count},${count},${count},1,3)`);
      assert.ok(close(found, 0.5, QUADRATURE_AGREEMENT), `${count}: ${String(found)}`);
    });
  });

  it("answers unequal Beta(α, 3) arms as their limiting form", () => {
    const [found] = answers("=BAYES.ABTEST(1E17,1E17,2E17,2E17,1,3)");
    assert.ok(close(found, BETA_THREE_ARMS_REFERENCE, QUADRATURE_AGREEMENT), `${String(found)}`);
  });

  it("answers Beta(α, 1) arms at counts near the largest double's square root", () => {
    [
      ["1E155,1E155,1E155,1E155", 0.5],
      ["1E155,1E155,3E155,3E155", 0.75],
    ].forEach(([arms, expected]) => {
      const [found] = answers(`=BAYES.ABTEST(${String(arms)})`);
      assert.ok(close(found, Number(expected), QUADRATURE_AGREEMENT), `${String(arms)}: ${String(found)}`);
    });
  });
});

describe("BAYES.ABTEST where both shapes are large, or one far beyond the other", () => {
  it("answers equal arms 1/2 where both shapes are large", () => {
    ["1E12,8.001E15,1E12,8.001E15"].forEach((arms) => {
      const [found] = answers(`=BAYES.ABTEST(${arms})`);
      assert.ok(close(found, 0.5, QUADRATURE_AGREEMENT), `${arms}: ${String(found)}`);
    });
    ["2.7E15,3E15,2.7E15,3E15", "1E17,2E17,1E17,2E17", "1E30,1E30,1E30,1E30,1,1E6", "1E30,1E30,1E30,1E30,1,1E8"].forEach((arms) => {
      const [found] = answers(`=BAYES.ABTEST(${arms})`);
      assert.ok(close(found, 0.5, Math.min(NARROW_AGREEMENT, placementTolerance(arms, 0.5))), `${arms}: ${String(found)}`);
    });
  });

  it("places a narrow B's transition over A's logit, either way round", () => {
    const expected = NARROW_B?.expected ?? Number.NaN;
    [
      ["149533581377536,149533581377536,1E26,1E26+67E10", expected],
      ["1E26,1E26+67E10,149533581377536,149533581377536", 1 - expected],
    ].forEach(([arms, expected]) => {
      const [found] = answers(`=BAYES.ABTEST(${String(arms)})`);
      const allowed = Math.min(NARROW_AGREEMENT, placementTolerance(String(arms), Number(expected)));
      assert.ok(close(found, Number(expected), allowed), `${String(arms)}: ${String(found)}`);
    });
  });

  it("answers equal arms 1/2 beside a prior shape near the smallest double, either way round", () => {
    ["0,1E18,0,1E18,1E-306,1", "1E18,1E18,1E18,1E18,1,1E-306"].forEach((arms) => {
      const [found] = answers(`=BAYES.ABTEST(${arms})`);
      assert.ok(close(found, 0.5, QUADRATURE_AGREEMENT), `${arms}: ${String(found)}`);
    });
  });

  it("keeps a small upper tail at ordinary counts", () => {
    const [found] = answers("=BAYES.ABTEST(50,50,0,50,0.5,1)");
    assert.ok(typeof found === "number" && Math.abs(found / 2 ** -101 - 1) < QUADRATURE_AGREEMENT, String(found));
  });

  it("integrates a density narrower than a double's spacing to 1", () => {
    [
      [1e12 + 1, 8.001e15 - 1e12 + 1],
      [1e17 + 1, 1e17 + 1],
      [1e30 + 1, 1e6],
      [1e30 + 1, 1e8],
    ].forEach(([alpha, beta]) => {
      const shape = { alpha, beta };
      assert.ok(
        close(
          LARGE_COUNT_QUADRATURE.overBeta(shape, shape, () => 1),
          1,
          NARROW_AGREEMENT,
        ),
        `${alpha}, ${beta}`,
      );
    });
  });
});

describe("BAYES.ABTEST where an arm cannot be placed, or a small prior shape meets a huge count", () => {
  // Over t this shape's tail bound puts nodes where its density underflows to 0; a NaN there must not reach the sum.
  it("skips the integrand where A's density is 0", () => {
    const shape = { alpha: 0.9, beta: 1e9 };
    const normaliser = logBeta(shape.alpha, shape.beta);
    const nanWhereDensityVanishes = (point: { logX: number; logComplement: number }): number =>
      shape.alpha * point.logX + shape.beta * point.logComplement - normaliser < DENSITY_SURELY_ZERO_LOG ? Number.NaN : 1;
    assert.ok(close(LARGE_COUNT_QUADRATURE.overBeta(shape, shape, nanWhereDensityVanishes), 1, QUADRATURE_AGREEMENT));
  });
  // Over x, the first interval of this narrow shape samples below 0.1, where its density underflows to 0.
  it("skips the integrand over x where A's density is 0", () => {
    const shape = { alpha: 20001, beta: 20001 };
    assert.ok(
      close(
        LARGE_COUNT_QUADRATURE.overBeta(shape, shape, (point) => (point.x < 0.1 ? Number.NaN : 1)),
        1,
        QUADRATURE_AGREEMENT,
      ),
    );
  });
  // Equal Beta(1, n + 1) arms tend to a ratio of unit exponentials, whose CDF is r/(1 + r): a 95% lift of −38/39 to 38.
  // Beside a point at 1E-20 the ratio is one unit exponential: −ln(0.975) − 1 to −ln(0.025) − 1.
  it("keeps a lift's scaled end of a shape of 1 where the scaled x is tiny", () => {
    const limits: readonly (readonly [string, number, number])[] = [
      ["0,1E15,0,1E15,1,1", -38 / 39, 38],
      ["0,1E20,0,1E20,1,1", -38 / 39, 38],
      ["1E20,1E40,0,1E20,1,1", -Math.log(0.975) - 1, -Math.log(0.025) - 1],
    ];
    limits.forEach(([arms, lower, upper]) => {
      const [low, high] = answers(`=BAYES.ABTEST(${arms},"lift_interval")`);
      assert.ok(close(low, lower, QUADRATURE_AGREEMENT) && close(high, upper, QUADRATURE_AGREEMENT), `${arms}: ${String(low)}, ${String(high)}`);
    });
  });
  // These are main's answers, kept with their error: a double cannot place such an A, and none is more accurate.
  // P(A < 1E-100) is below 2^40001·1E-100^20001 and P(B ≥ 1E-100) below E[B²]/1E-200: the answer rounds to 0.
  it("answers 0 where B's tail is not finite only where A's density is 0, placed or not", () => {
    ["20000,40000,10000,1E305", "1E20,2E20,10000,1E308"].forEach((arms) => assert.equal(answers(`=BAYES.ABTEST(${arms})`)[0], 0, arms));
  });

  // E[(B/A)^2000] is a product of beta moments each below 0.51, so P(B > A) rounds to 0 one way and 1 the other.
  it("picks the winner beside a second shape far beyond the first's square, either way round", () => {
    assert.equal(answers("=BAYES.ABTEST(1E10,1E120,1E10,2E120)")[0], 0);
    assert.equal(answers("=BAYES.ABTEST(1E10,2E120,1E10,1E120)")[0], 1);
  });
  // Equal arms give 1/2; beside a shape this far beyond the other's square the gamma limit holds it there.
  it("answers 1/2 for equal arms beside a second shape far beyond the first's square", () => {
    assert.ok(close(answers("=BAYES.ABTEST(1E13,1E300,1E13,1E300)")[0], 0.5, QUADRATURE_AGREEMENT));
  });

  it("answers as before where an arm is too narrow for a double to place", () => {
    const before: readonly (readonly [string, number])[] = [
      ["1E22,2E22,1E22,2E22", 0.5000012943332185],
      // B's distribution below a shape of 1 is not established: beside an unheld A such a B keeps main's integral.
      ["1E40,4E40,0,0,5E-324,5E-324", 0],
      // A spread in x just past a double's spacing: a double holds it, so it keeps main's answer and its error.
      ["6E30,1.2E31,6E30,1.2E31", 0.5398335925973966],
      ["1,2,1E22,2E22,0.5,0.5", 0.5000000000000002],
      ["1E22,2E22,1,2,0.5,0.5", 0.5000010547911424],
      ["1E20,2E20,1E8,2E8", 0.5000000627214639],
      ['1E20,2E20,1E8,2E8,1,1,"expected_loss"', 0.000014104741269846782],
      // The lift's roots are now found on the log ratio's own scale, which moves their last digits (nearer mpmath's).
      ['1E20,2E20,2.5E7,5E7,1,1,"lift_interval"', -0.0002771807629767671],
      ['1E20,2E20,0,0,1,0.0001,"lift_interval"', 0.9999999997171567],
    ];
    before.forEach(([arms, expected]) => assert.ok(matchesAcrossPlatforms(answers(`=BAYES.ABTEST(${arms})`)[0], expected), arms));
  });
  it("answers equal arms 1/2 for a small prior shape beside a count near the largest double's square root", () => {
    ["1,3", "1,65", "1,0.5"].forEach((prior) => {
      const [found] = answers(`=BAYES.ABTEST(1E155,1E155,1E155,1E155,${prior})`);
      assert.ok(close(found, 0.5, QUADRATURE_AGREEMENT), `${prior}: ${String(found)}`);
    });
  });
});

// Where A is a point beside B, here A's placed arm at 1/2 beside B ~ Beta(30.5, 1), P(B > A) is B's tail at A's mean,
// 1 − 2^−30.5; equal arms answer 1/2.
const PLACED_POINT_REFERENCES: readonly (readonly [string, number])[] = [
  ["1E17,2E17,30,30,0.5,1", 1 - 2 ** -30.5],
  ["4.2E15,8.4E15,4.2E15,8.4E15", 0.5],
];
// A double places x to a fraction of an arm's spread, so a quadrature node's density and tail are read up to that
// fraction away: the relative error grows with the tail's depth z = √(−2 ln p), at least 1, over the spacings the
// narrower arm's logit spread spans (√(1/α + 1/β) over ε·max(|ln(α/β)|, 1)), on top of the agreement every quadrature here is held to (`QUADRATURE_AGREEMENT`), which a tighter fixed
// agreement elsewhere in this file keeps. It is checked on the references here, below 2^53 and past it, and on arms far
// apart deep in both tails.
const PLACEMENT_ERROR_PER_DEPTH = 64;
// main's expected loss for arms far apart, B below A; E[A] − E[B] alone is about 0.2499999995.
const FAR_APART_LOSS = 0.24999999947358023;
const placedSpacings = ([alpha, beta]: readonly [number, number]): number =>
  Math.sqrt(1 / alpha + 1 / beta) / (Number.EPSILON * Math.max(Math.abs(Math.log(alpha) - Math.log(beta)), 1));

/** The agreement the placement bound allows for `BAYES.ABTEST(arms)` answering `expected`. */
function placementTolerance(arms: string, expected: number): number {
  const [successesA, trialsA, successesB, trialsB, priorA = 1, priorB = 1] = arms.split(",").map(countOf);
  const prior: [number, number] = [priorA, priorB];
  const spacings = Math.min(placedSpacings(betaShapes(successesA, trialsA, prior)), placedSpacings(betaShapes(successesB, trialsB, prior)));
  return (PLACEMENT_ERROR_PER_DEPTH * Math.max(Math.sqrt(-2 * Math.log(expected)), 1)) / spacings + QUADRATURE_AGREEMENT;
}

describe("BAYES.ABTEST where an arm is placed, to the agreement a double's placement allows", () => {
  it("answers arms far apart, whose densities' product peaks deep in both tails, within the placement bound", () => {
    placementCases("deepTail").forEach(({ arms, expected }) => {
      const [found] = answers(`=BAYES.ABTEST(${arms})`);
      assert.ok(close(found, expected, placementTolerance(arms, expected)), `${arms}: ${String(found)}`);
    });
  });

  // B's distribution is no gamma tail between narrow arms a few spreads apart: each bound is main's distance from mpmath.
  it("answers narrow arms a few spreads apart no further from mpmath than main", () => {
    const mainAnswers = new Map([
      ["1581138830,1581138830,0,1581138830,1E17,3E17", 0.000022278547118226045],
      ["32000000000,32000000000,0,32000000000,1E18,3E18", 8.790044102318548e-151],
    ]);
    assert.equal(placementCases("narrowPair").length, mainAnswers.size);
    placementCases("narrowPair").forEach(({ arms, expected }) => {
      const [found] = answers(`=BAYES.ABTEST(${arms})`);
      const mainError = Math.abs((mainAnswers.get(arms) ?? Number.NaN) - expected);
      assert.ok(typeof found === "number" && Math.abs(found - expected) <= mainError, `${arms}: ${String(found)}`);
    });
  });

  it("keeps the expected loss beside arms far apart as main had it: only the probability takes the product's breaks", () => {
    const [found] = answers('=BAYES.ABTEST(4.5E15,9E15,2.5E8,1E9,1,1,"expected_loss")');
    assert.ok(close(found, FAR_APART_LOSS, QUADRATURE_AGREEMENT), String(found));
  });

  it("answers arms of equal trial totals, and a point beside a placed arm, within the placement bound", () => {
    [...placementCases("placed").map(({ arms, expected }): readonly [string, number] => [arms, expected]), ...PLACED_POINT_REFERENCES].forEach(
      ([arms, expected]) => {
        const [found] = answers(`=BAYES.ABTEST(${arms})`);
        assert.ok(close(found, expected, placementTolerance(arms, expected)), `${arms}: ${String(found)}`);
      },
    );
  });

  it("answers arms alike in a prior shape far below or near the smallest double to the quadrature's agreement", () => {
    ["1E17,1E17,1E17,1E17,1,1E-20", "0,0,0,0,2.51E-307,1"].forEach((arms) => {
      const [found] = answers(`=BAYES.ABTEST(${arms})`);
      assert.ok(close(found, 0.5, QUADRATURE_AGREEMENT), `${arms}: ${String(found)}`);
    });
  });

  it("answers #NUM! where a shape's sum passes the largest double, which no break can be placed about", () => {
    assert.deepEqual(answers("=BAYES.ABTEST(1E308,1E308,1E308,1E308,1,1E308)")[0], "#NUM!");
  });
});

describe("BAYES.ABTEST where a prior shape is near the smallest double", () => {
  it("answers #NUM! rather than failing where a prior shape is too small for its tail to be integrated", () => {
    assert.deepEqual(answers('=BAYES.ABTEST(1E17,1E17,1E17,1E17,0.5,1E-310,"expected_loss")')[0], "#NUM!");
    const [found] = answers("=BAYES.ABTEST(1,1,1,1,1E-310,0.5)");
    assert.ok(close(found, 0.5, QUADRATURE_AGREEMENT), `${String(found)}`);
  });

  it("answers P(B > A) beside such a prior β, its tail past the largest usable logit taken in closed form", () => {
    const [found] = answers("=BAYES.ABTEST(1E17,1E17,1E17,1E17,0.5,1E-310)");
    assert.ok(close(found, 0.5, QUADRATURE_AGREEMENT), `${String(found)}`);
  });

  it("answers 0 where that closed form's decay passes the largest double", () => {
    assert.equal(answers("=BAYES.ABTEST(0,0,0,1.4E308,1.4E308,0.01)")[0], 0);
  });

  it("answers #NUM! where A's shape overflows, though the ceiling bounds its tail", () => {
    assert.equal(answers("=BAYES.ABTEST(1E308,1E308,0,0,1E308,0.01)")[0], "#NUM!");
  });
});

describe("BAYES.ABTEST on each side of LARGE_COUNT trials", () => {
  it("keeps the cutoff at 2^32 trials", () => {
    assert.equal(LARGE_COUNT, 2 ** 32);
  });

  it("gates on either arm's trials reaching LARGE_COUNT, inclusively", () => {
    const [below, at] = [LARGE_COUNT - 1, LARGE_COUNT];
    assert.equal(isLargeCount(below, below), false);
    [
      [below, at],
      [at, below],
      [at, at],
    ].forEach(([countA, countB]) => assert.equal(isLargeCount(countA ?? 0, countB ?? 0), true, `${countA}, ${countB}`));
  });

  // All successes with a prior β of 1E-8: equal arms answer 1/2 on either route.
  it("answers equal arms 1/2 just below the cutoff and at it", () => {
    const [below, at] = [LARGE_COUNT - 1, LARGE_COUNT];
    [
      [below, below],
      [below, at],
      [at, below],
      [at, at],
    ].forEach(([countA, countB]) => {
      const [found] = answers(`=BAYES.ABTEST(${countA},${countA},${countB},${countB},1,1E-8)`);
      assert.ok(close(found, 0.5, QUADRATURE_AGREEMENT), `${countA}, ${countB}: ${String(found)}`);
    });
  });
});

describe("BAYES.ABTEST past LARGE_COUNT trials, where the expected loss meets its ceiling of A's mean", () => {
  // Beside B ~ Beta(1, n + 1), A ~ Beta(n + 1, 1) is above B but for a negligible tail: the loss is E[pA] − E[pB] = n/(n + 2).
  it("keeps the expected loss within A's mean and 1", () => {
    const n = 5.6e15;
    const [found] = answers('=BAYES.ABTEST(5.6E15,5.6E15,0,5.6E15,1,1,"expected_loss")');
    assert.ok(typeof found === "number" && found <= (n + 1) / (n + 2), String(found));
    assert.ok(close(found, n / (n + 2), QUADRATURE_AGREEMENT), String(found));
  });

  // Two Beta(½, m) arms lose E[max(G − G′, 0)]/m for G, G′ ~ Gamma(½), which is 1/(πm).
  it("keeps the expected loss where the ceiling's larger ratio overflows", () => {
    const [found] = answers('=BAYES.ABTEST(0,1E308,0,1E308,0.5,1,"expected_loss")');
    assert.ok(close(found, 1e-308 / Math.PI, QUADRATURE_AGREEMENT), String(found));
  });
});

describe("BAYES.ABTEST past LARGE_COUNT trials, where an answer is tiny", () => {
  // E[B^(n+½)] for B ~ Beta(½, 38) is ∏ (i + ½)/(n + 1 + i) over i < 38, four of the smallest subnormal doubles.
  it("keeps a probability its first quadrature rounds to 0", () => {
    assert.ok(Object.is(answers("=BAYES.ABTEST(4375598916,4375598916,0,37,0.5,1)")[0], 4 * Number.MIN_VALUE));
    assert.ok(Object.is(answers("=BAYES.ABTEST(4300000000,4300000000,0,37,0.5,1)")[0], 8 * Number.MIN_VALUE));
    assert.ok(
      Object.is(
        LARGE_COUNT_QUADRATURE.overBeta({ alpha: 2, beta: 3 }, { alpha: 2, beta: 3 }, () => 0),
        0,
      ),
    );
  });

  // Beside A ~ Beta(1, 11), B ~ Beta(n + 1, 1) loses 11! / ((n + 2)(n + 3)…(n + 13)).
  it("keeps the expected loss beside a B of β 1", () => {
    const n = 8e15;
    const exact = Array.from({ length: 12 }, (_, k) => (k + 1) / (n + 2 + k)).reduce((product, factor) => product * factor) / 12;
    const [found] = answers('=BAYES.ABTEST(0,10,8E15,8E15,1,1,"expected_loss")');
    assert.ok(close(found, exact, QUADRATURE_AGREEMENT), String(found));
  });

  // Beside A ~ Beta(1, 4), B ~ Beta(n + 1, 2) loses 4! · 3! / ((n + 3)(n + 4)…(n + 7)).
  it("keeps the expected loss beside a B of β 2", () => {
    const n = 2.7e15;
    const exact = 144 / Array.from({ length: 5 }, (_, k) => n + 3 + k).reduce((product, factor) => product * factor);
    const [found] = answers('=BAYES.ABTEST(0,2,2.7E15,2.7E15,1,2,"expected_loss")');
    assert.ok(close(found, exact, QUADRATURE_AGREEMENT), String(found));
  });

  // Beside A ~ Beta(1, n + ½), B ~ Beta(1, ½) loses ½ / ((n + 3/2)(n + 2)), all of it from x near 0.
  it("keeps the expected loss where B's mean is past ½ but A sits near 0", () => {
    const n = 8e15;
    const [found] = answers('=BAYES.ABTEST(0,8E15,0,0,1,0.5,"expected_loss")');
    assert.ok(close(found, 0.5 / ((n + 1.5) * (n + 2)), QUADRATURE_AGREEMENT), String(found));
  });

  // Beta(2E-100, 1E-100) sits at 0 with a third of its mass, where A ~ Beta(1, 1E15 − 1) loses its whole mean.
  it("keeps the expected loss below A's mean beside a B at 0 and 1", () => {
    const meanOfA = 1 / 1e15;
    const [found] = answers('=BAYES.ABTEST(1,1E15,0,0,2E-100,1E-100,"expected_loss")');
    assert.ok(typeof found === "number" && found <= meanOfA, String(found));
    assert.ok(close(found, meanOfA / 3, QUADRATURE_AGREEMENT), String(found));
  });

  // A prior of 1E-200 puts Beta(1E-200, 1E-200) at 0 and 1 with half the mass each; beside it A loses half its mean.
  it("keeps the expected loss beside a prior of 1E-200", () => {
    const n = LARGE_COUNT;
    const [nearZero] = answers(`=BAYES.ABTEST(0,${n},0,0,1E-200,1E-200,"expected_loss")`);
    const [nearOne] = answers(`=BAYES.ABTEST(${n},${n},0,0,1E-200,1E-200,"expected_loss")`);
    assert.ok(close(nearZero, 0.5e-200 / n, QUADRATURE_AGREEMENT), String(nearZero));
    assert.ok(close(nearOne, 0.5, QUADRATURE_AGREEMENT), String(nearOne));
  });

  // Two Beta(1, m) arms lose 1/(m + 1) − 1/(2m + 1), a subnormal at m = 1E308.
  it("keeps the expected loss beside a prior β of 1E308", () => {
    const [found] = answers(`=BAYES.ABTEST(0,${LARGE_COUNT},0,0,1,1E308,"expected_loss")`);
    assert.ok(close(found, 0.5e-308, QUADRATURE_AGREEMENT), String(found));
  });

  it("breaks a lift's large-count quadrature where the scaled arm ends", () => {
    const interval = liftInterval({ alpha: 2, beta: 1.0625 }, { alpha: 4, beta: 0.0625 }, 0.95, LARGE_COUNT_QUADRATURE);
    const lower = isSpreadsheetErrorValue(interval) ? interval : interval[0];
    assert.ok(close(lower, LIFT_LOWER?.expected ?? Number.NaN, QUADRATURE_AGREEMENT), String(lower));
  });
});

describe("a Beta posterior's shapes past 2^53", () => {
  it("counts the failures before adding the prior, so a prior of 1 is not lost", () => {
    assert.deepEqual(betaShapes(1e17, 1e17, [1, 1]), [1e17 + 1, 1]);
    assert.deepEqual(betaShapes(0, 1e17, [1, 1]), [1, 1e17 + 1]);
    assert.deepEqual(betaShapes(3, 10, [0.5, 2]), [3.5, 9]);
  });

  it("BAYES.BINOMIAL keeps the prior on the failures' side", () => {
    assert.deepEqual(answers("=BAYES.BINOMIAL(1E17,1E17)").slice(0, 2), [1e17, 1]);
    assert.deepEqual(answers("=BAYES.BINOMIAL(100,100,0.5,1E-12)").slice(0, 2), [100.5, 1e-12]);
  });

  it("breaks a lift's quadrature where the scaled arm ends", () => {
    const [lower] = answers(`=BAYES.ABTEST(${LIFT_LOWER?.arms ?? ""})`);
    assert.ok(close(lower, LIFT_LOWER?.expected ?? Number.NaN, QUADRATURE_AGREEMENT), String(lower));
  });
});

describe("BAYES.ABTEST against closed forms for heavy-tailed Beta(α, 1) arms", () => {
  HEAVY_TAILED_PRIORS.forEach((prior) =>
    HEAVY_TAILED_SUCCESSES.forEach(([successesA, successesB]) => {
      const arms = `${successesA}, ${successesA}, ${successesB}, ${successesB}, ${prior}, 1`;
      it(`BAYES.ABTEST(${arms})`, () => {
        const [probability, loss, lower, upper] = closedForms(prior + successesA, prior + successesB, LIFT_LEVEL);
        assert.ok(close(answers(`=BAYES.ABTEST(${arms})`)[0], probability ?? 0, QUADRATURE_AGREEMENT));
        assert.ok(close(answers(`=BAYES.ABTEST(${arms}, "expected_loss")`)[0], loss ?? 0, QUADRATURE_AGREEMENT));
        const [liftLower, liftUpper] = answers(`=BAYES.ABTEST(${arms}, "lift_interval", ${LIFT_LEVEL})`);
        assert.ok(close(liftLower, Math.expm1(lower ?? 0), QUADRATURE_AGREEMENT), `lower ${String(liftLower)}`);
        assert.ok(close(typeof liftUpper === "number" ? Math.log1p(liftUpper) : liftUpper, upper ?? 0, QUADRATURE_AGREEMENT), `upper ${String(liftUpper)}`);
      });
    }),
  );
});

const meanAndEnds = (row: number[], meanAt: number): number[] => [row[meanAt] ?? Number.NaN, ...row.slice(-2)];

const baseSeed = Number(process.env["BAYES_SEED"] ?? Date.now() % 1_000_000);

/** A beta posterior from a random count, sometimes past the exact sum's reach. */
function randomShape(random: () => number): BetaShape {
  const trials = pick(random, [5, 60, 800, 3 * EXACT_TERMS]);
  const successes = Math.floor(random() * (trials + 1));
  const prior = pick(random, [1, 0.5, 2.5, 0.2, 0.05]);
  const [alpha, beta] = betaShapes(successes, trials, [prior, prior]);
  return { alpha, beta };
}

describe(`generated posteriors (seed ${baseSeed}; rerun with BAYES_SEED=${baseSeed})`, () => {
  it("the exact sum agrees with the quadrature, and P(B > A) + P(A > B) = 1", () => {
    forTrials(baseSeed, 40, (random) => {
      const [a, b] = [randomShape(random), randomShape(random)];
      const bBetter = probabilityBBetter(a, b, ORDINARY_COUNT_QUADRATURE);
      assert.ok(Math.abs(bBetter - quadratureBBeatsA(a, b, ORDINARY_COUNT_QUADRATURE)) <= QUADRATURE_AGREEMENT, `${JSON.stringify([a, b])}`);
      assert.ok(Math.abs(bBetter + probabilityBBetter(b, a, ORDINARY_COUNT_QUADRATURE) - 1) <= QUADRATURE_AGREEMENT, `${JSON.stringify([a, b])}`);
    });
  });

  it("the expected losses either way round differ by the difference of the means", () => {
    forTrials(baseSeed + 3, 40, (random) => {
      const [a, b] = [randomShape(random), randomShape(random)];
      const difference = expectedLossOfB(a, b, ORDINARY_COUNT_QUADRATURE) - expectedLossOfB(b, a, ORDINARY_COUNT_QUADRATURE);
      assert.ok(Math.abs(difference - (meanOf(a) - meanOf(b))) <= QUADRATURE_AGREEMENT, JSON.stringify([a, b]));
    });
  });

  it("every interval holds the posterior mean, and a higher level widens it", () => {
    forTrials(baseSeed + 1, 60, (random) => {
      const trials = Math.floor(random() * 500);
      const successes = Math.floor(random() * (trials + 1));
      const [narrow, wide] = [0.5 + random() * 0.2, 0.9 + random() * 0.09];
      const [prior, exposure]: [[number, number], number] = [[1 + random(), 1 + random()], 1 + random() * 50];
      const posteriors = [narrow, wide].map((level) => betaPosterior(successes, trials, prior, level));
      const rates = [narrow, wide].map((level) => gammaPosterior(successes, exposure, prior, level));
      const data = Array.from({ length: 2 + (trials % 30) }, () => random() * 10);
      const normals = [narrow, wide].map((level) => normalPosterior(data, REFERENCE_NORMAL_PRIOR, level));
      (
        [
          [posteriors, 2],
          [rates, 2],
          [normals, 0],
        ] satisfies [typeof posteriors, number][]
      ).forEach(([pair, meanAt]) => {
        const [inner, outer] = pair.map((row) => (isSpreadsheetErrorValue(row) ? [] : meanAndEnds(row, meanAt)));
        const [mean = 0, low = 0, high = 0] = inner ?? [];
        assert.ok(low <= mean && mean <= high && (outer?.[1] ?? 0) <= low && high <= (outer?.[2] ?? 0), JSON.stringify(pair));
      });
    });
  });

  it("the lift interval lies above 0 exactly when P(B > A) is past its upper tail", () => {
    forTrials(baseSeed + 2, 12, (random) => {
      const [a, b] = [randomShape(random), randomShape(random)];
      const interval = liftInterval(a, b, LIFT_LEVEL, ORDINARY_COUNT_QUADRATURE);
      const bBetter = probabilityBBetter(a, b, ORDINARY_COUNT_QUADRATURE);
      const [lowTail, highTail] = [(1 - LIFT_LEVEL) / 2, (1 + LIFT_LEVEL) / 2];
      if (isSpreadsheetErrorValue(interval) || [lowTail, highTail].some((tail) => Math.abs(bBetter - tail) < QUADRATURE_AGREEMENT)) return;
      assert.equal(interval[0] > 0, bBetter > highTail, JSON.stringify({ a, b, interval, bBetter }));
      assert.equal(interval[1] < 0, bBetter < lowTail, JSON.stringify({ a, b, interval, bBetter }));
    });
  });
});

// A small mean's spread spans more doubles over x than over its logit, by about |ln mean|: x is placed to ε·x.
const placedSpacingsInX = ([alpha, beta]: readonly [number, number]): number =>
  (Math.sqrt(alpha / (alpha + beta)) * Math.sqrt(beta / (alpha + beta))) / Math.sqrt(alpha + beta + 1) / ((alpha / (alpha + beta)) * Number.EPSILON);
const TINY_MEAN_TRIALS = 30;

describe(`BAYES.ABTEST for smooth arms of a tiny mean, integrated over x (seed ${baseSeed + 5})`, () => {
  // Equal arms are 1/2 exactly; each bound is main's distance from it, so a branch that loses main's accuracy fails.
  it("answers no further from 1/2 than main where x spans more spacings than the logit", () => {
    [
      ["1E16,1E50,1E16,1E50", 0.499999980360045],
      ["2E13,1E50,2E13,1E50", 0.500000000470093],
    ].forEach(([arms, mainAnswer]) => {
      const [found] = answers(`=BAYES.ABTEST(${String(arms)})`);
      const mainError = Math.abs(Number(mainAnswer) - 0.5);
      assert.ok(typeof found === "number" && Math.abs(found - 0.5) <= mainError + Number.EPSILON, `${String(arms)}: ${String(found)}`);
    });
  });

  it("answers drawn equal arms 1/2 within x's placement bound", () => {
    forTrials(baseSeed + 5, TINY_MEAN_TRIALS, (random) => {
      const successes = Number((10 ** (8 + random() * 9)).toPrecision(2));
      const trials = Number((10 ** (20 + random() * 280)).toPrecision(2));
      const [found] = answers(`=BAYES.ABTEST(${successes},${trials},${successes},${trials})`);
      const tolerance = PLACEMENT_ERROR_PER_DEPTH / placedSpacingsInX(betaShapes(successes, trials, [1, 1])) + QUADRATURE_AGREEMENT;
      assert.ok(close(found, 0.5, tolerance), `BAYES_SEED=${baseSeed}: ${successes},${trials}: ${String(found)}`);
    });
  });
});

// All-success arms (tests/tools/generate_bayes_large_count_digits_reference.py), in closed form or, under a prior β
// below 1, by the gamma limit's numerical quantiles: the interval's ends and the expected loss shrink with the counts,
// so each is held relative to itself.
describe("BAYES.ABTEST's digits past LARGE_COUNT trials, where the answer is far below the tolerances' scale", () => {
  referenceCases("bayes-large-count-digits-reference.json", isReferenceCase).forEach(({ formula, expected }) => {
    it(formula, () => {
      const found = answers(formula);
      assert.equal(found.length, expected.length);
      expected.forEach((value, index) => assert.ok(close(found[index], value, QUADRATURE_AGREEMENT), `${index}: ${String(found[index])} vs ${value}`));
    });
  });
  // A prior β far below 1 can hold the quantile closer to 0 than the smallest double: each end is then 0, within it.
  ["1E15,1E15,1E15,1E15,1,0.00001", "2.5E100,2.5E100,2.5E100,2.5E100,1,0.00005", "1E180,1E180,1E180,1E180,1,0.00005"].forEach((arms) => {
    it(`answers ends below the smallest double as 0 for ${arms}`, () => {
      const ends = answers(`=BAYES.ABTEST(${arms},"lift_interval")`);
      assert.equal(ends.length, 2);
      ends.forEach((end) => assert.ok(typeof end === "number" && Math.abs(end) <= Number.MIN_VALUE, String(end)));
    });
  });

  // Identical arms too narrow to place: their quadrature can cross away from the quantile and leave the ends reversed.
  ["1E40,2E40,1E40,2E40", "1E300,2E300,1E300,2E300"].forEach((arms) => {
    it(`answers #NUM!, not reversed ends, for identical unplaced arms ${arms}`, () => {
      assert.deepEqual(answers(`=BAYES.ABTEST(${arms},1,1,"lift_interval")`), ["#NUM!"]);
    });
  });
});
