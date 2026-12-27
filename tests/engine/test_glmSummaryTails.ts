// The summary of a binomial log-link fit whose maximum the counts fix: every row's mean, failure shares and residual
// from the counts exactly, and the likelihood gain over the null model.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { exactMaximum, knownFit, pooledShare } from "../../src/engine/functions/glm-summary-tails-math.ts";
import { tailedHalfDeviances } from "../../src/engine/functions/glm-tail-math.ts";

// Trials whose count products, times a share's log ratio, pass the doubles though the gain does not; and the rows
// beside the first that bring the pooled share to 5/16.
const TOP_TRIALS = 63 * 2 ** 1018;
const BACK_ROWS = 16;
// The divergences in doubles, against the gain from the exact shares.
const GAIN_TOLERANCE = 1e-13;
// Half a share's step at μ near ½.
const HALF_STEP = 2 ** -54;

// Trials past the doubles' integers, where a pooled share falls between two doubles.
const HUGE = 2 ** 125;
const GAP = 2 ** 72;
// Trials that are not a power of two, so (T − s)/T rounds where the counts do not.
const FIVE_EIGHTHS_HUGE = 5 * 2 ** 123;
const THREE_QUARTERS = 0.75;
const HALF = 0.5;

describe("exactMaximum", () => {
  it("rounds a share between two doubles once, its rows' residuals kept either side of it", () => {
    const share = pooledShare([HUGE / 2, HUGE / 2 + GAP], [HUGE, HUGE], [0, 1]);
    const [low, high] = [exactMaximum(HUGE / 2, HUGE, share), exactMaximum(HUGE / 2 + GAP, HUGE, share)];
    assert.equal(low.mean, HALF);
    assert.equal(low.failure, HALF - HALF_STEP);
    assert.deepEqual([low.tail.residual, high.tail.residual], [-HALF_STEP, HALF_STEP]);
  });

  it("forms the residual from the counts where the failure shares round", () => {
    const successes = [THREE_QUARTERS * FIVE_EIGHTHS_HUGE, THREE_QUARTERS * FIVE_EIGHTHS_HUGE + GAP];
    const trials = [FIVE_EIGHTHS_HUGE, FIVE_EIGHTHS_HUGE];
    const share = pooledShare(successes, trials, [0, 1]);
    const residual = exactMaximum(successes[1] ?? 0, FIVE_EIGHTHS_HUGE, share).tail.residual;
    assert.equal(residual, GAP / 2 / FIVE_EIGHTHS_HUGE);
  });
});

describe("knownFit", () => {
  const successes = [HUGE / 2, HUGE / 2 + GAP, HUGE / 4, HUGE / 4 + GAP];
  const data = { ys: successes.map((count) => count / HUGE), weights: successes.map(() => HUGE), successes };
  const sharing = (counts: number[]): { ys: number[]; weights: number[]; successes: number[] } => ({
    ys: counts.map((count) => count / HUGE),
    weights: counts.map(() => HUGE),
    successes: counts,
  });

  it("takes each group's pooled share where the groups are as many as the coefficients", () => {
    const design = [
      [1, 1, 1, 1],
      [0, 0, 1, 1],
    ];
    const known = knownFit(data, design, 2);
    assert.deepEqual(
      known?.maxima.map(({ mean }) => mean),
      [HALF, HALF, HALF / 2 + HALF_STEP, HALF / 2 + HALF_STEP],
    );
    assert.ok((known?.likelihoodGain ?? 0) > 0);
  });

  it("takes the pooled share where every score vanishes there beside a constant column, the groups' shares equal or not", () => {
    const slope = [-1, 0, 1];
    const symmetric = sharing([HUGE / 2, HUGE / 2 + GAP, HUGE / 2]);
    const known = knownFit(symmetric, [slope.map(() => 1), slope], 2);
    assert.deepEqual(
      known?.maxima.map(({ mean }) => mean),
      [HALF, HALF, HALF],
    );
    assert.equal(known?.likelihoodGain, 0);
    assert.equal(knownFit(symmetric, [slope], 1), null);
  });

  it("is null where a score does not vanish and the groups outnumber the coefficients, without counts, or at a share of 1", () => {
    const design = [
      [1, 1, 1, 1],
      [0, 1, 2, 3],
    ];
    assert.equal(knownFit(data, design, 2), null);
    assert.equal(knownFit({ ys: data.ys, weights: data.weights }, [[1, 1, 1, 1]], 1), null);
    assert.equal(knownFit({ ys: [1], weights: [HUGE], successes: [HUGE] }, [[1]], 1), null);
  });

  it("keeps a gain within the doubles whose count products would pass them", () => {
    const [front, back, pooled] = [15 / 16, 35 / 128, 5 / 16];
    const shares = [front, ...Array.from({ length: BACK_ROWS }, () => back)];
    const weights = shares.map(() => TOP_TRIALS);
    const fit = knownFit(
      { ys: shares, weights, successes: shares.map((share) => share * TOP_TRIALS) },
      [shares.map(() => 1), shares.map((_, row) => Math.min(row, 1))],
      2,
    );
    const divergence = (share: number): number => share * Math.log(share / pooled) + (1 - share) * Math.log((1 - share) / (1 - pooled));
    const gain = TOP_TRIALS * (divergence(front) + BACK_ROWS * divergence(back));
    assert.ok(
      Number.isFinite(gain) && Math.abs((fit?.likelihoodGain ?? Number.NaN) - gain) <= GAIN_TOLERANCE * gain,
      `${String(fit?.likelihoodGain)} vs ${gain}`,
    );
  });
});

describe("tailedHalfDeviances", () => {
  it("takes a zero-success row's success side as T·μ", () => {
    const [trials, mean] = [10, 0.6];
    const tails = { observed: 1, fitted: 1 - mean, residual: -mean };
    const expected = trials * mean + trials * (Math.log(1 / (1 - mean)) - mean);
    assert.ok(Math.abs(tailedHalfDeviances(0, mean, trials, tails, tails.residual) - expected) < Number.EPSILON * expected);
  });
});
