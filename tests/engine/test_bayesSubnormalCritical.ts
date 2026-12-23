// BAYES.NORMAL's half-width where its t critical value is below the normal doubles though the half-width is not: t is
// carried as a mantissa and a power of two through the posterior's scale (#423). Also its half-width at ν = 2·SMALLEST
// beside the levels whose t passes the search's cap. Checked against mpmath
// (tests/tools/generate_bayes_level_target_reference.py).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { referenceCases } from "./referenceFixture.ts";
import { normalPosterior } from "../../src/engine/functions/conjugate-posterior-math.ts";
import { cappedStudentCritical, studentCritical, subnormalStudentCritical } from "../../src/engine/functions/distribution-math.ts";
import { scaledPosteriorReach } from "../../src/engine/functions/normal-posterior-reach-math.ts";
import { SMALLEST_NORMAL } from "../../src/engine/decimalText.ts";
import { BRACKET_CAP } from "../../src/engine/functions/doubling-bracket-math.ts";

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
// ν in minimum units, and the level in minimum units near which a tiny ν's t passes the cap.
const TINY_DF_CROSSINGS = [
  { units: 2, crossing: 2163 },
  { units: 10, crossing: 10808 },
];
const CROSSING_SPAN = 3;
const answerOf = ({ level, df, kappa, beta }: ReachCase): unknown => normalPosterior([], { mean: 0, kappa, alpha: df / 2, beta }, level);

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

  it("keeps the capped critical value at or below the search's cap, its closed form included", () => {
    tinyDfCases.forEach(({ level, df }) => assert.ok(cappedStudentCritical(level, df) <= BRACKET_CAP, `${level}, ${df}`));
  });

  it("never falls from one level to the next across the cap, in either rule", () => {
    TINY_DF_CROSSINGS.forEach(({ units, crossing }) => {
      const levels = Array.from({ length: 2 * CROSSING_SPAN }, (_, k) => (crossing - CROSSING_SPAN + k) * Number.MIN_VALUE);
      [studentCritical, cappedStudentCritical].forEach((critical) => {
        const found = levels.map((level) => critical(level, units * Number.MIN_VALUE));
        const answered = found.filter((t) => !Number.isNaN(t));
        assert.ok(found.slice(answered.length).every(Number.isNaN), `${critical.name}: an answer after NaN`);
        answered.slice(1).forEach((t, at) => assert.ok(t >= (answered[at] ?? 0), `${critical.name} ν ${units}·MIN: ${answered[at]} then ${t}`));
      });
    });
  });

  it("answers the cap with the capped rule where the closed form is past it", () => {
    assert.equal(cappedStudentCritical(10809 * Number.MIN_VALUE, 10 * Number.MIN_VALUE), BRACKET_CAP);
  });
});
