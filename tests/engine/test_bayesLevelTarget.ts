// BAYES.NORMAL's t critical value below the search's cap, solved from the exact level rather than the rounded tail
// (1 − level)/2, whose lost digits a tiny ν magnifies in t (#318). Checked against mpmath
// (tests/tools/generate_bayes_level_target_reference.py), and from a level of ½ up against the rounded-tail search.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { referenceCases } from "./referenceFixture.ts";
import { forTrials } from "./seededRandom.ts";
import { cappedStudentCritical, cappedStudentUpperQuantile } from "../../src/engine/functions/distribution-math.ts";
import { normalPosterior } from "../../src/engine/functions/conjugate-posterior-math.ts";

// The issue's bound; the measured error is a small fraction of it.
const ISSUE_TOLERANCE = 1e-12;
const HALF = 0.5;
const REACH_COLUMN = 5;
const TINY_LEVEL = 1e-300;
const DECADES_OF_DF = 13;
const baseSeed = Number(process.env["LEVEL_TARGET_SEED"] ?? 318);

interface LevelCase {
  level: number;
  df: number;
  t: number;
}
const isLevelCase = (value: unknown): value is LevelCase =>
  typeof value === "object" && value !== null && ["level", "df", "t"].every((key) => typeof Reflect.get(value, key) === "number");
const cases = referenceCases("bayes-normal-level-target-reference.json", isLevelCase);
const relativeError = (found: unknown, expected: number): number => (typeof found === "number" ? Math.abs(found / expected - 1) : Number.POSITIVE_INFINITY);

describe("the t critical value from the exact level (#318)", () => {
  it("is within the issue's bound of mpmath at tiny and ordinary ν", () => {
    cases.forEach(({ level, df, t }) => {
      const found = cappedStudentCritical(level, df);
      assert.ok(relativeError(found, t) <= ISSUE_TOLERANCE, `level ${level}, ν ${df}: ${found} against ${t}`);
    });
  });

  it("gives BAYES.NORMAL's half-width, where the posterior's scale is 1", () => {
    cases.forEach(({ level, df, t }) => {
      const answer = normalPosterior([], { mean: 0, kappa: 1, alpha: df / 2, beta: df / 2 }, level);
      assert.ok(Array.isArray(answer) && relativeError(answer[REACH_COLUMN], t) <= ISSUE_TOLERANCE, `level ${level}, ν ${df}: ${JSON.stringify(answer)}`);
    });
  });

  it("keeps the rounded-tail search's bits from a level of ½ up, where 1 − level is exact", () => {
    forTrials(baseSeed, 400, (random) => {
      const [level, df] = [HALF + random() * HALF, 10 ** (DECADES_OF_DF * (random() - HALF))];
      assert.ok(Object.is(cappedStudentCritical(level, df), cappedStudentUpperQuantile((1 - level) / 2, df)), `seed ${baseSeed}: ${level}, ${df}`);
    });
  });

  it("answers the normal's √(π/2)·level at a tiny level and an infinite ν, directly and through the posterior", () => {
    const expected = Math.sqrt(Math.PI / 2) * TINY_LEVEL;
    assert.ok(relativeError(cappedStudentCritical(TINY_LEVEL, Number.POSITIVE_INFINITY), expected) <= ISSUE_TOLERANCE);
    const answer = normalPosterior([], { mean: 0, kappa: 1, alpha: Number.MAX_VALUE, beta: Number.MAX_VALUE }, TINY_LEVEL);
    assert.ok(Array.isArray(answer) && relativeError(answer[REACH_COLUMN], expected) <= ISSUE_TOLERANCE, JSON.stringify(answer));
  });

  it("answers mpmath's t at a level whose 1 − level rounds to 1, where the rounded tail gave 0", () => {
    assert.equal(cappedStudentUpperQuantile((1 - TINY_LEVEL) / 2, 1), 0);
    const tiny = cases.find(({ level, df }) => level === TINY_LEVEL && df === 1);
    assert.ok(tiny !== undefined && relativeError(cappedStudentCritical(TINY_LEVEL, 1), tiny.t) <= ISSUE_TOLERANCE);
  });
});
