// BAYES.BINOMIAL, BAYES.POISSON, BAYES.NORMAL and BAYES.ABTEST against scipy 1.18.1
// (tests/tools/generate_bayes_reference.py), their argument rules, and generated properties.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials, pick } from "./seededRandom.ts";
import { EXACT_TERMS, expectedLossOfB, liftInterval, probabilityBBetter, quadratureBBeatsA } from "../../src/engine/functions/ab-test-math.ts";
import { cdfAt, meanOf, overBeta, upperTailAt, type BetaShape } from "../../src/engine/functions/beta-quadrature-math.ts";
import { betaPosterior, gammaPosterior, normalPosterior, REFERENCE_NORMAL_PRIOR } from "../../src/engine/functions/conjugate-posterior-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { StoredCellValue } from "../../src/engine/types.ts";

// Closed forms and scipy's quantiles agree to rounding; the A/B answers are quadratures on both sides.
const RELATIVE_AGREEMENT = 1e-10;
const QUADRATURE_AGREEMENT = 1e-9;
const LIFT_LEVEL = 0.9;

interface ReferenceCase {
  formula: string;
  expected: number[];
  data?: number[][];
  tolerance?: number;
}

const isNumberRows = (value: unknown): value is number[][] =>
  Array.isArray(value) && value.every((row) => Array.isArray(row) && row.every((cell) => typeof cell === "number"));

const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((entry) => typeof entry === "number");

const isReferenceCase = (value: unknown): value is ReferenceCase => {
  if (!isObject(value)) return false;
  const [formula, expected, data, tolerance] = ["formula", "expected", "data", "tolerance"].map((key) => Reflect.get(value, key));
  const known = typeof formula === "string" && isNumbers(expected) && (data === undefined || isNumberRows(data));
  return known && (tolerance === undefined || typeof tolerance === "number");
};

const answers = (formula: string, data: StoredCellValue[][] = [[0]]): unknown[] => spilledBeside(formula, data).flat();
const close = (found: unknown, expected: number, tolerance: number): boolean =>
  typeof found === "number" && Math.abs(found - expected) <= tolerance * Math.max(Math.abs(expected), Number.MIN_VALUE);

describe("BAYES functions against scipy", () => {
  referenceCases("bayes-reference.json", isReferenceCase).forEach(({ formula, expected, data, tolerance: given }) => {
    it(formula, () => {
      const found = answers(formula, data);
      const tolerance = given ?? (formula.startsWith("=BAYES.ABTEST") ? QUADRATURE_AGREEMENT : RELATIVE_AGREEMENT);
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

/** Units in the last place a quadrature answer in [½, 1) may sit from an exact one; one unit there is ε / 2. */
const BETA_ONE_ULPS = 4;

describe("BAYES.ABTEST's quadrature probability", () => {
  it("stays a probability where its upper-tail factor is just below 1 and the sum rounds past it", () => {
    const [probability] = answers("=BAYES.ABTEST(0,9,2,2,1.5,2.220446049250313E-15)");
    assert.ok(typeof probability === "number" && probability <= 1, `${String(probability)}`);
  });

  it("keeps the upper integral for two Beta(α, 1) arms, where its answer is m / (a + m)", () => {
    const [rateA, rateB] = [1000.5, 1000.5 + 9004500000];
    const [probability] = answers(`=BAYES.ABTEST(0,0,9004500000,9004500000,${rateA},1)`);
    const exact = closedForms(rateA, rateB, LIFT_LEVEL)[0] ?? Number.NaN;
    assert.ok(Math.abs(Number(probability) - exact) <= (BETA_ONE_ULPS * Number.EPSILON) / 2, `${String(probability)} vs ${exact}`);
  });
});

const TINY = 2 ** -21;
const upperIntegral = (a: BetaShape, b: BetaShape): number => overBeta(a, b, (point) => upperTailAt(point, b));
const complementIntegral = (a: BetaShape, b: BetaShape): number => 1 - overBeta(a, b, (point) => cdfAt(point, b));

/** Shapes each just outside one condition of the complement's permit, where the two integrals differ. */
const OUTSIDE_PERMIT: readonly (readonly [string, BetaShape, BetaShape])[] = [
  ["A's β not below 3", { alpha: 1e9, beta: 3 + TINY }, { alpha: 1e9, beta: TINY }],
  ["B's β not tiny", { alpha: 5.5, beta: 1 + 2 ** -13 }, { alpha: 6.5, beta: 2 ** -13 }],
  ["the upper integral not past 0.99", { alpha: 1.5, beta: TINY }, { alpha: 1.5, beta: TINY }],
  ["B's α below 1", { alpha: 1 + 164 * 2 ** -50, beta: 1 + 2 ** -50 }, { alpha: 164 * 2 ** -50, beta: 2 ** -50 }],
];

describe("BAYES.ABTEST's choice between the upper integral and its complement", () => {
  OUTSIDE_PERMIT.forEach(([condition, a, b]) => {
    it(`keeps the upper integral where ${condition}`, () => {
      assert.notEqual(upperIntegral(a, b), complementIntegral(a, b));
      assert.equal(quadratureBBeatsA(a, b), upperIntegral(a, b));
    });
  });

  it("takes the complement inside the permit, as in the issue's =BAYES.ABTEST(0,1,1,1,1.5,1E-14)", () => {
    const [a, b] = [
      { alpha: 1.5, beta: 1 + 1e-14 },
      { alpha: 2.5, beta: 1e-14 },
    ];
    assert.notEqual(upperIntegral(a, b), complementIntegral(a, b));
    assert.equal(quadratureBBeatsA(a, b), complementIntegral(a, b));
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
  return { alpha: prior + successes, beta: prior + trials - successes };
}

describe(`generated posteriors (seed ${baseSeed}; rerun with BAYES_SEED=${baseSeed})`, () => {
  it("the exact sum agrees with the quadrature, and P(B > A) + P(A > B) = 1", () => {
    forTrials(baseSeed, 40, (random) => {
      const [a, b] = [randomShape(random), randomShape(random)];
      const bBetter = probabilityBBetter(a, b);
      assert.ok(Math.abs(bBetter - quadratureBBeatsA(a, b)) <= QUADRATURE_AGREEMENT, `${JSON.stringify([a, b])}`);
      assert.ok(Math.abs(bBetter + probabilityBBetter(b, a) - 1) <= QUADRATURE_AGREEMENT, `${JSON.stringify([a, b])}`);
    });
  });

  it("the expected losses either way round differ by the difference of the means", () => {
    forTrials(baseSeed + 3, 40, (random) => {
      const [a, b] = [randomShape(random), randomShape(random)];
      const difference = expectedLossOfB(a, b) - expectedLossOfB(b, a);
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
      const interval = liftInterval(a, b, LIFT_LEVEL);
      const bBetter = probabilityBBetter(a, b);
      const [lowTail, highTail] = [(1 - LIFT_LEVEL) / 2, (1 + LIFT_LEVEL) / 2];
      if (isSpreadsheetErrorValue(interval) || [lowTail, highTail].some((tail) => Math.abs(bBetter - tail) < QUADRATURE_AGREEMENT)) return;
      assert.equal(interval[0] > 0, bBetter > highTail, JSON.stringify({ a, b, interval, bBetter }));
      assert.equal(interval[1] < 0, bBetter < lowTail, JSON.stringify({ a, b, interval, bBetter }));
    });
  });
});
