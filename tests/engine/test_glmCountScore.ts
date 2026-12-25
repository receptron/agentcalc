// A count fit's score summed in plain doubles where its terms allow (glm-count-score-math.ts): the running sum with
// its rounding carried apart answers only where it is the exact sum rounded once.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { boundedSum } from "../../src/engine/functions/glm-count-score-math.ts";
import { exactSum } from "../../src/engine/functions/exact-residual-math.ts";

const SEED = Number(process.env["GLM_COUNT_SCORE_SEED"] ?? Date.now() % 1_000_000);
const CASES = 2000;
const LARGEST_TERMS = 60;
// Terms spread over this many powers of two each way, so sums cancel and round in every way.
const POWER_SPREAD = 80;

describe(`boundedSum against the exact sum (GLM_COUNT_SCORE_SEED=${SEED})`, () => {
  let state = SEED;
  const random = (): number => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648;
  const term = (): number => (random() < 0.5 ? -1 : 1) * (1 + random()) * 2 ** Math.round((random() * 2 - 1) * POWER_SPREAD);

  it("answers the exact sum rounded once, or nothing", () => {
    const answered = Array.from({ length: CASES }, () => {
      const terms = Array.from({ length: 1 + Math.floor(random() * LARGEST_TERMS) }, term);
      const cancelled = random() < 0.5 ? [...terms, ...terms.slice(1).map((value) => -value)] : terms;
      const sum = boundedSum(cancelled);
      if (sum !== undefined) assert.equal(sum, exactSum(cancelled), JSON.stringify(cancelled));
      return sum !== undefined;
    });
    assert.ok(answered.some(Boolean), "answers some");
  });

  it("answers 0 for no terms and a single term as it stands", () => {
    assert.equal(boundedSum([]), 0);
    assert.equal(boundedSum([3.5]), 3.5);
  });

  it("answers nothing where the sum passes the doubles", () => assert.equal(boundedSum([Number.MAX_VALUE, Number.MAX_VALUE]), undefined));

  it("answers 1 for 1E60 + 1E30 + 1 − 1E30 − 1E60, or nothing", () => {
    const sum = boundedSum([1e60, 1e30, 1, -1e30, -1e60]);
    assert.ok(sum === undefined || sum === 1, `${sum}`);
  });
});
