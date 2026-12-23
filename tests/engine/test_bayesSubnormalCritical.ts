// BAYES.NORMAL's half-width where its t critical value is below the normal doubles though the half-width is not: t is
// carried as a mantissa and a power of two through the posterior's scale (#423). Also its half-width at ν = 2·SMALLEST
// beside the levels whose t passes the search's cap, where the closed form at a subnormal ν answers. Checked against mpmath
// (tests/tools/generate_bayes_level_target_reference.py).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { referenceCases } from "./referenceFixture.ts";
import { normalPosterior } from "../../src/engine/functions/conjugate-posterior-math.ts";
import { cappedStudentCritical, subnormalStudentCritical } from "../../src/engine/functions/distribution-math.ts";
import { subnormalFreedomCritical } from "../../src/engine/functions/small-level-critical-math.ts";
import { scaledPosteriorReach } from "../../src/engine/functions/normal-posterior-reach-math.ts";
import { SMALLEST_NORMAL } from "../../src/engine/decimalText.ts";

// The critical value's bound since #318; the density at 0 that t divides by is a few units off at some ν.
const REACH_TOLERANCE = 1e-12;
const [LOWER_COLUMN, UPPER_COLUMN] = [4, 5];

interface ReachCase {
  kind: string;
  level: number;
  df: number;
  kappa: number;
  beta: number;
  reach: number;
}
const isReachCase = (value: unknown): value is ReachCase =>
  typeof value === "object" &&
  value !== null &&
  typeof Reflect.get(value, "kind") === "string" &&
  ["level", "df", "kappa", "beta", "reach"].every((key) => typeof Reflect.get(value, key) === "number");
const reachCases = referenceCases("bayes-normal-scaled-reach-reference.json", isReachCase);
const cases = reachCases.filter(({ kind }) => kind === "subnormal t");
const tinyDfCases = reachCases.filter(({ kind }) => kind === "tiny df cap");
const relativeError = (found: unknown, expected: number): number => (typeof found === "number" ? Math.abs(found / expected - 1) : Number.POSITIVE_INFINITY);
// A normal ν at which a level of 2^-60, the tiny-ν form's last, has its sinh overflow.
const NORMAL_TINY_DF = 1.2199180562424804e-21;
const CROSSING_SPAN = 3;
const unitLevels = (df: number, around: number): { df: number; levels: number[] } => ({
  df,
  levels: Array.from({ length: 2 * CROSSING_SPAN }, (_, k) => (around - CROSSING_SPAN + k) * Number.MIN_VALUE),
});
// ν and the levels across which a tiny ν's t passes the cap, or its closed form hands off to the search.
const TINY_DF_CROSSINGS = [
  unitLevels(2 * Number.MIN_VALUE, 2163),
  unitLevels(10 * Number.MIN_VALUE, 10808),
  { df: NORMAL_TINY_DF, levels: [2 ** -60, 2 ** -60 * (1 + Number.EPSILON)] },
];
const answerOf = ({ level, df, kappa, beta }: ReachCase): unknown => normalPosterior([], { mean: 0, kappa, alpha: df / 2, beta }, level);
const halfWidthOf = (level: number, df: number): number => {
  const answer = normalPosterior([], { mean: 0, kappa: 1, alpha: df / 2, beta: df / 2 }, level);
  return Array.isArray(answer) && typeof answer[UPPER_COLUMN] === "number" ? answer[UPPER_COLUMN] : Number.NaN;
};

describe("BAYES.NORMAL's half-width with a t below the normal doubles (#423)", () => {
  it("is within the critical value's bound of mpmath's, both ends", () => {
    cases.forEach((row) => {
      const answer = answerOf(row);
      assert.ok(Array.isArray(answer), JSON.stringify(row));
      assert.ok(relativeError(answer[UPPER_COLUMN], row.reach) <= REACH_TOLERANCE, `${JSON.stringify(row)}: ${JSON.stringify(answer)}`);
      assert.ok(relativeError(-answer[LOWER_COLUMN], row.reach) <= REACH_TOLERANCE, `${JSON.stringify(row)}: ${JSON.stringify(answer)}`);
    });
  });

  it("covers t below the normal doubles, which the plain critical value rounds", () => {
    assert.ok(cases.length > 0);
    cases.forEach(({ level, df }) => {
      assert.ok(cappedStudentCritical(level, df) < SMALLEST_NORMAL && subnormalStudentCritical(level, df) !== null, `${level}, ${df}`);
    });
  });

  it("takes the plain critical value where t is a normal double", () => {
    [
      [2e-308, 1],
      [1e-300, 1],
      [0.5, 3],
    ].forEach(([level = 0, df = 0]) => assert.equal(subnormalStudentCritical(level, df), null, `${level}, ${df}`));
  });

  it("answers an infinite or zero scale as the product does", () => {
    const critical = { mantissa: 1, exponent: -1060 };
    assert.equal(scaledPosteriorReach(critical, { alpha: 1, kappa: 1, beta: Number.POSITIVE_INFINITY }), Number.POSITIVE_INFINITY);
    assert.equal(scaledPosteriorReach(critical, { alpha: Number.POSITIVE_INFINITY, kappa: 1, beta: 1 }), 0);
  });
});

describe("BAYES.NORMAL's half-width at ν = 2·SMALLEST beside the search's cap (#423)", () => {
  it("is within the critical value's bound of mpmath's on both sides of the cap", () => {
    assert.ok(tinyDfCases.some(({ reach }) => reach < 2 ** 1023) && tinyDfCases.some(({ reach }) => reach > 2 ** 1023));
    tinyDfCases.forEach((row) => {
      const answer = answerOf(row);
      assert.ok(
        Array.isArray(answer) && relativeError(answer[UPPER_COLUMN], row.reach) <= REACH_TOLERANCE,
        `${JSON.stringify(row)}: ${JSON.stringify(answer)}`,
      );
    });
  });

  it("never falls from one level to the next across the cap, nor where the closed form hands off at a normal ν", () => {
    TINY_DF_CROSSINGS.forEach(({ df, levels }) => {
      const found = levels.map((level) => halfWidthOf(level, df));
      const reaches = found.filter((reach) => !Number.isNaN(reach));
      assert.ok(found.slice(reaches.length).every(Number.isNaN), `ν ${df}: an answer past the largest double`);
      reaches.slice(1).forEach((reach, at) => assert.ok(reach >= (reaches[at] ?? 0), `ν ${df}: ${reaches[at]} then ${reach}`));
    });
  });

  it("leaves the shared critical values to their own routes", () => {
    assert.equal(subnormalFreedomCritical(2 ** -60, NORMAL_TINY_DF), null);
    assert.equal(subnormalFreedomCritical(2164 * Number.MIN_VALUE, 2 * Number.MIN_VALUE), null);
    assert.equal(subnormalFreedomCritical(2162 * Number.MIN_VALUE, 2 * Number.MIN_VALUE), 4.663503081048138e307);
  });
});
