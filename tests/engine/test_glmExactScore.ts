// A Gaussian log or inverse fit's score from the exact products of its factors (glm-exact-score-math.ts): each term
// x·w·(dμ/dη)·(y − μ) exact, each column summed exactly and rounded once, with its own power of two.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { exactProductScores, exactShrunkMoves, type SlopeFactors } from "../../src/engine/functions/glm-exact-score-math.ts";
import type { ScaledScores } from "../../src/engine/functions/glm-count-score-math.ts";

const SEED = Number(process.env["GLM_EXACT_SCORE_SEED"] ?? Date.now() % 1_000_000);
const CASES = 500;
const LARGEST_ROWS = 12;
// Small integers, whose products and sums over a few rows are exact in doubles.
const LARGEST_ENTRY = 64;
const LOG: SlopeFactors = (mean) => [mean];
const INVERSE: SlopeFactors = (mean) => [-mean, mean];

const valueOf = (scores: ScaledScores, column: number): number => (scores.scaled[column] ?? Number.NaN) * 2 ** (scores.exponents[column] ?? Number.NaN);

describe(`exactProductScores (GLM_EXACT_SCORE_SEED=${SEED})`, () => {
  let state = SEED;
  const random = (): number => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648;
  const entry = (): number => Math.round((random() * 2 - 1) * LARGEST_ENTRY);

  it("answers the plain sum where every product and sum is exact in doubles", () => {
    Array.from({ length: CASES }).forEach(() => {
      const rows = 1 + Math.floor(random() * LARGEST_ROWS);
      const [ys, means, weights, x] = [0, 1, 2, 3].map(() => Array.from({ length: rows }, entry));
      const plain = (factors: SlopeFactors): number =>
        ys.reduce(
          (total, y, row) => total + (x[row] ?? 0) * (weights[row] ?? 0) * factors(means[row] ?? 0).reduce((a, b) => a * b, 1) * (y - (means[row] ?? 0)),
          0,
        );
      [LOG, INVERSE].forEach((factors) => {
        const scores = exactProductScores({ ys, weights, design: [x] }, means, factors, 0);
        assert.equal(valueOf(scores, 0), plain(factors), JSON.stringify({ ys, means, weights, x }));
      });
    });
  });

  it("keeps a score whose rounded terms would cancel to 0", () => {
    // Σ (y − 1) over 2^60, 1 and −2^60 is −2; each y − 1 rounded alone sums to 0.
    const scores = exactProductScores({ ys: [2 ** 60, 1, -(2 ** 60)], weights: [1, 1, 1], design: [[1, 1, 1]] }, [1, 1, 1], LOG, 0);
    assert.equal(valueOf(scores, 0), -2);
  });

  it("takes −μ·μ·(y − μ) exactly, not its rounding", () => {
    // μ = 1 + 2^−52 at y = 0 gives μ³ = 1 + 3·2^−52 + 3·2^−104 + 2^−156; the second row takes 1 + 3·2^−52 off it.
    const mean = 1 + 2 ** -52;
    const design = [[1, 1 + 3 * 2 ** -52]];
    const scores = exactProductScores({ ys: [0, 2], weights: [1, 1], design }, [mean, 1], INVERSE, 0);
    assert.equal(valueOf(scores, 0), 3 * 2 ** -104 + 2 ** -156);
  });

  it("carries a score past the doubles as its own power of two, less the weights' common power", () => {
    const scores = exactProductScores({ ys: [3], weights: [2 ** 600], design: [[2 ** 600]] }, [1], LOG, 10);
    assert.equal((scores.scaled[0] ?? 0) * 2 ** ((scores.exponents[0] ?? 0) - 1000), 2 ** (1201 - 10 - 1000));
  });

  it("answers 0 for rows with no weight, no x or an outcome at its mean", () => {
    const scores = exactProductScores({ ys: [5, 5, 2], weights: [0, 1, 1], design: [[1, 0, 1]] }, [1, 1, 2], INVERSE, 0);
    assert.equal(valueOf(scores, 0), 0);
  });
});

// The largest power a move may reach, as GLM's IRLS keeps it.
const LARGEST_MOVE_POWER = 1022;

describe("exactShrunkMoves", () => {
  it("keeps every finite move where one covariance product alone passes the doubles", () => {
    // 1.5·2^1023 times its mantissa 1.5 overflows before its score's 2^−1100; the other moves sit 2^1000 and 2^−3 apart.
    const covariance = [
      [1.5 * 2 ** 1023, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ];
    const moves = exactShrunkMoves(covariance, { scaled: [1.5, 1, 1.25], exponents: [-1100, 1000, -3] }, LARGEST_MOVE_POWER);
    assert.deepEqual(moves, [2.25 * 2 ** -77, 2 ** 1000, 1.25 * 2 ** -3]);
  });

  it("shrinks every move by one power of two where the largest passes the doubles, their ratios kept", () => {
    const covariance = [
      [2 ** 1023, 0],
      [0, 2 ** 1023],
    ];
    const [large, small] = exactShrunkMoves(covariance, { scaled: [1.5, -1.5], exponents: [100, -900] }, LARGEST_MOVE_POWER);
    assert.ok(Math.abs(large ?? Infinity) < 2 ** LARGEST_MOVE_POWER, `${large}`);
    assert.equal((large ?? 0) / -(small ?? 0), 2 ** 1000);
  });

  it("sums a line's terms exactly before rounding, so terms that cancel past the doubles leave their remainder", () => {
    const moves = exactShrunkMoves([[2 ** 1000, -(2 ** 1000), 1]], { scaled: [1.5, 1.5, 1], exponents: [100, 100, 0] }, LARGEST_MOVE_POWER);
    assert.deepEqual(moves, [1]);
  });

  it("answers 0 for no score", () => {
    assert.deepEqual(exactShrunkMoves([[1, 2]], { scaled: [0, 0], exponents: [0, 0] }, LARGEST_MOVE_POWER), [0]);
  });
});
