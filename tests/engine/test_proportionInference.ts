// BINOM.TEST and PROPORTION.CI, which Excel and Google Sheets do not have. Checked against
// scipy.stats.binomtest and statsmodels' proportion_confint (the fixture written by
// tests/tools/generate_proportion_inference_reference.py), against the binomial probabilities summed
// from their definition over generated counts, and the argument rules. Generated cases print their
// seed; rerun one with PROPORTION_INFERENCE_SEED=<seed>.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { binomialTest } from "../../src/engine/functions/binomial-test-math.ts";
import { binomialPmf } from "../../src/engine/functions/distribution-families-math.ts";
import { PROPORTION_METHODS, proportionInterval, type Interval } from "../../src/engine/functions/proportion-interval-math.ts";
import { normalUpperQuantile } from "../../src/engine/functions/distribution-math.ts";
import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { valuesOf } from "./formulaColumns.ts";
import { expectReferenceCases, expectReferenceTables, isClose, referenceTables } from "./scipyReference.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const FIXTURE = "proportion-inference-reference.json";
const ROUNDS = 200;
const SCIPY_TOLERANCE = 1 + 1e-7;
// A limit or a tail summed in another order can land an ulp or so to either side.
const ROUNDING = 1e-12;

const spilled = (formula: string): CellValue[][] => spilledBeside(formula, [[""]]);
const answer = (formula: string, columns: (number | string)[][] = []): CellValue | undefined => valuesOf([formula], columns)[0];

/** Each part is written in one of the formulas, so the fixture covers it. */
const expectCovered = (formulas: readonly string[], parts: readonly string[]): void =>
  parts.forEach((part) =>
    assert.ok(
      formulas.some((formula) => formula.includes(part)),
      part,
    ),
  );

const limitsOf = (interval: Interval | SpreadsheetError): Interval => {
  if (!Array.isArray(interval)) throw new Error(`an interval, not ${interval}`);
  return interval;
};

describe("against scipy.stats and statsmodels", () => {
  it("answers every BINOM.TEST case of the fixture within 1e-9", () => {
    const cases = expectReferenceCases(FIXTURE);
    expectCovered(
      cases.map(({ formula }) => formula),
      ['"less"', '"greater"', '"two-sided"', "BINOM.TEST(0,", ",0.0,", ",1.0,"],
    );
    assert.ok(cases.some(({ value }) => value === "#NUM!"));
  });

  it("spills statsmodels' interval for every PROPORTION.CI case of the fixture, each method and the default", () => {
    expectReferenceTables(FIXTURE);
    expectCovered(
      referenceTables(FIXTURE).map(({ formula }) => formula),
      [...PROPORTION_METHODS.map((method) => `"${method}"`), "=PROPORTION.CI(0,", "=PROPORTION.CI(7,20)"],
    );
  });
});

describe("the issue's examples", () => {
  it("BINOM.TEST(7, 20, 0.5) is scipy's p value", () => {
    assert.ok(isClose(answer("=BINOM.TEST(7, 20, 0.5)"), 0.263175964355469));
  });

  it("PROPORTION.CI(7, 20) spills each method's lower and upper limits", () => {
    const expected: [string, Interval][] = [
      ["", [0.181191824101082, 0.567145723314764]],
      [', 0.05, "beta"', [0.153909204784541, 0.592188534532828]],
      [', 0.05, "agresti_coull"', [0.179926361438228, 0.568411185977618]],
      [', 0.05, "jeffreys"', [0.172276213631912, 0.567766093841496]],
      [', 0.05, "normal"', [0.140962696904606, 0.559037303095394]],
    ];
    expected.forEach(([tail, limits]) => {
      const [row = [], ...rest] = spilled(`=PROPORTION.CI(7, 20${tail})`);
      assert.equal(rest.length, 0, tail);
      assert.ok(
        limits.every((limit, at) => isClose(row[at], limit, 1e-8)),
        `${tail}: ${JSON.stringify(row)}`,
      );
    });
  });
});

describe("reading the arguments", () => {
  it("takes p 0.5, alternative two-sided, alpha 0.05 and method wilson when left out or written empty", () => {
    assert.equal(answer("=BINOM.TEST(7,20)"), answer('=BINOM.TEST(7,20,0.5,"two-sided")'));
    assert.equal(answer('=BINOM.TEST(7,20,,"less")'), answer('=BINOM.TEST(7,20,0.5,"less")'));
    assert.deepEqual(spilled("=PROPORTION.CI(7,20)"), spilled('=PROPORTION.CI(7,20,0.05,"wilson")'));
    assert.deepEqual(spilled('=PROPORTION.CI(7,20,,"beta")'), spilled('=PROPORTION.CI(7,20,0.05,"beta")'));
  });

  it("reads the words in any case, and another word is #VALUE!", () => {
    assert.equal(answer('=BINOM.TEST(7,20,0.5,"GREATER")'), answer('=BINOM.TEST(7,20,0.5,"greater")'));
    assert.deepEqual(spilled('=PROPORTION.CI(7,20,0.05,"Jeffreys")'), spilled('=PROPORTION.CI(7,20,0.05,"jeffreys")'));
    assert.equal(answer('=BINOM.TEST(7,20,0.5,"smaller")'), "#VALUE!");
    assert.deepEqual(spilled('=PROPORTION.CI(7,20,0.05,"exact")'), [["#VALUE!"]]);
  });

  it("truncates BINOM.TEST's counts as BINOM.DIST does", () => {
    assert.equal(answer("=BINOM.TEST(7.9,20.6,0.3)"), answer("=BINOM.TEST(7,20,0.3)"));
  });

  it("reads cells, answers an error argument, and a text argument is #VALUE!", () => {
    assert.equal(answer("=BINOM.TEST(A1,A2,A3)", [[7, 20, 0.5]]), answer("=BINOM.TEST(7,20,0.5)"));
    assert.equal(answer("=BINOM.TEST(A1,20)", [["=NA()"]]), "#N/A");
    assert.equal(answer('=BINOM.TEST("seven",20)'), "#VALUE!");
    assert.deepEqual(spilled("=PROPORTION.CI(1/0,20)"), [["#DIV/0!"]]);
    assert.deepEqual(spilled('=PROPORTION.CI(7,"twenty")'), [["#VALUE!"]]);
  });

  it("lifts BINOM.TEST over arrays as BINOM.DIST lifts", () => {
    assert.deepEqual(spilled("=BINOM.TEST({1,7,20},20)"), [[1, 7, 20].map((k) => answer(`=BINOM.TEST(${k},20)`))]);
  });

  it("answers the domain errors", () => {
    ["=BINOM.TEST(21,20)", "=BINOM.TEST(-1,20)", "=BINOM.TEST(0,0)", "=BINOM.TEST(0.5,0.9)", "=BINOM.TEST(3,20,1.01)", "=BINOM.TEST(3,20,-0.01)"].forEach(
      (formula) => assert.equal(answer(formula), "#NUM!", formula),
    );
    [
      "=PROPORTION.CI(21,20)",
      "=PROPORTION.CI(-1,20)",
      "=PROPORTION.CI(-1,-1)",
      "=PROPORTION.CI(7,20,0)",
      "=PROPORTION.CI(7,20,1)",
      "=PROPORTION.CI(7,20,-0.5)",
    ].forEach((formula) => assert.deepEqual(spilled(formula), [["#NUM!"]], formula));
    assert.deepEqual(spilled("=PROPORTION.CI(0,0)"), [["#DIV/0!"]]);
  });
});

describe("the rules on their own", () => {
  it("answers #NUM! for values that are not numbers or not finite", () => {
    [
      [Number.NaN, 20, 0.5],
      [7, Number.POSITIVE_INFINITY, 0.5],
      [7, 20, Number.NaN],
    ].forEach(([k = 0, n = 0, p = 0]) => assert.equal(binomialTest(k, n, p, "two-sided"), NUM_ERROR));
    [
      [Number.NaN, 20, 0.05],
      [7, Number.POSITIVE_INFINITY, 0.05],
      [7, 20, Number.NaN],
    ].forEach(([k = 0, n = 0, alpha = 0]) => assert.equal(proportionInterval(k, n, alpha, "wilson"), NUM_ERROR));
    assert.equal(proportionInterval(0, 0, 0.05, "beta"), DIV_ZERO_ERROR);
  });

  it("answers the extremes of p: certain outcomes have p value 1, impossible ones 0", () => {
    assert.equal(binomialTest(0, 12, 0, "two-sided"), 1);
    assert.equal(binomialTest(3, 12, 0, "two-sided"), 0);
    assert.equal(binomialTest(12, 12, 1, "two-sided"), 1);
    assert.equal(binomialTest(5, 12, 1, "two-sided"), 0);
    assert.equal(binomialTest(0, 12, 0.3, "greater"), 1);
    assert.equal(binomialTest(12, 12, 0.3, "less"), 1);
  });

  it("answers Wilson's exact 0 and 1 at no successes and all of them, which centre − spread misses by ulps", () => {
    [1, 30, 1000, 25000].forEach((n) => {
      assert.equal(limitsOf(proportionInterval(0, n, 0.05, "wilson"))[0], 0, `${n}`);
      assert.equal(limitsOf(proportionInterval(n, n, 0.05, "wilson"))[1], 1, `${n}`);
    });
  });

  it("keeps Wilson's limit at no successes over the most trials a double counts, z²/n / (1 + z²/n)", () => {
    const n = Number.MAX_SAFE_INTEGER;
    const ratio = normalUpperQuantile(0.025) ** 2 / n;
    assert.ok(isClose(limitsOf(proportionInterval(0, n, 0.05, "wilson"))[1], ratio / (1 + ratio), 1e-12));
  });

  it("refuses trials past 2^53, which a double no longer counts in whole numbers", () => {
    assert.equal(proportionInterval(1, 2 ** 53, 0.05, "wilson"), NUM_ERROR);
    assert.equal(binomialTest(1, 2 ** 53, 0.5, "less"), NUM_ERROR);
  });

  it("is closer than scipy where scipy loses digits at a billion trials and more", () => {
    // mpmath at 40 digits: I(x; 2, 1e9 − 1) = 0.975 at 5.5716433782029e-9; scipy's beta.isf answers 5.5716434291e-9.
    assert.ok(isClose(limitsOf(proportionInterval(1, 1e9, 0.05, "beta"))[1], 5.5716433782029e-9, 1e-12));
    // k is the mode, so every outcome is no likelier than it: the p value is 1, where scipy answers 0.99972.
    assert.equal(binomialTest(333_333_333_333, 1e12, 1 / 3, "two-sided"), 1);
  });

  it("pins Clopper-Pearson's open end to 0 and 1 at no successes and all of them", () => {
    assert.equal(limitsOf(proportionInterval(0, 9, 0.05, "beta"))[0], 0);
    assert.equal(limitsOf(proportionInterval(9, 9, 0.05, "beta"))[1], 1);
  });
});

/** scipy's two-sided rule from its definition: every outcome no likelier than k, within scipy's tolerance. */
const twoSidedByDefinition = (k: number, n: number, p: number): number => {
  const limit = binomialPmf(k, n, p) * SCIPY_TOLERANCE;
  const outcomes = Array.from({ length: n + 1 }, (_, x) => binomialPmf(x, n, p));
  return Math.min(
    1,
    outcomes.filter((probability) => probability <= limit).reduce((sum, probability) => sum + probability, 0),
  );
};

const baseSeed = Number(process.env["PROPORTION_INFERENCE_SEED"] ?? Date.now() % 1_000_000);

/** p as a cell holds it once typed: the formulas below read their literal at 15 significant digits, as Excel does. */
const typedProbability = (drawn: number): number => Number(answer(`=${drawn}`));

const drawCounts = (random: Random): [number, number] => {
  const n = 1 + Math.floor(random() * pick(random, [5, 40, 300]));
  return [Math.floor(random() * (n + 1)), n];
};

describe(`generated counts (seed ${baseSeed}; rerun with PROPORTION_INFERENCE_SEED=${baseSeed})`, () => {
  it("BINOM.TEST's one-sided tails are BINOM.DIST's, and two-sided sums the outcomes no likelier than k", () => {
    const seed = baseSeed;
    const random = seededRandom(seed);
    Array.from({ length: ROUNDS }, () => {
      const [k, n] = drawCounts(random);
      const p = typedProbability(pick(random, [random(), k / n, 0.5]));
      const label = `seed ${seed}: k=${k} n=${n} p=${p}`;
      const cumulative = answer(`=BINOM.DIST(${k},${n},${p},TRUE)`);
      const below = k === 0 ? 0 : answer(`=BINOM.DIST(${k - 1},${n},${p},TRUE)`);
      assert.ok(typeof cumulative === "number" && typeof below === "number", label);
      assert.ok(isClose(binomialTest(k, n, p, "less"), cumulative), label);
      assert.ok(Math.abs(Number(binomialTest(k, n, p, "greater")) - (1 - below)) < ROUNDING, label);
      assert.ok(Math.abs(Number(binomialTest(k, n, p, "two-sided")) - twoSidedByDefinition(k, n, p)) < ROUNDING, label);
    });
  });

  it("reads p as a typed cell would, so both sides of a tail see the same p", () => {
    assert.equal(typedProbability(0.9999980248976499), 0.999998024897649);
    assert.equal(typedProbability(0.5), 0.5);
    const p = typedProbability(0.9999980248976499);
    assert.ok(isClose(binomialTest(24, 31, p, "less"), Number(answer(`=BINOM.DIST(24,31,${p},TRUE)`))));
  });

  it("PROPORTION.CI's limits lie in [0, 1], hold the observed proportion but for Jeffreys, and widen as alpha falls", () => {
    const seed = baseSeed;
    const random = seededRandom(seed);
    Array.from({ length: ROUNDS }, () => {
      const [k, n] = drawCounts(random);
      const method = pick(random, PROPORTION_METHODS);
      const alpha = 0.001 + random() * 0.5;
      const label = `seed ${seed}: k=${k} n=${n} alpha=${alpha} ${method}`;
      const [lower, upper] = limitsOf(proportionInterval(k, n, alpha, method));
      const [wideLower, wideUpper] = limitsOf(proportionInterval(k, n, alpha / 2, method));
      assert.ok(lower >= 0 && lower <= upper && upper <= 1, label);
      assert.ok(method === "jeffreys" || (lower <= k / n + ROUNDING && k / n <= upper + ROUNDING), label);
      assert.ok(wideLower <= lower + ROUNDING && upper <= wideUpper + ROUNDING, label);
    });
  });
});
