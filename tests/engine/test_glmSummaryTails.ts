// The tails a binomial log-link fit's summary takes: where q − f holds the residual y − μ lost, decided once per fitted
// share and never within the predictor's rounding; and, where the counts fix the fit's maximum, every row's from them.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { exactMaximum, fittedTails, knownFit, pooledShare } from "../../src/engine/functions/glm-summary-tails-math.ts";
import { tailedHalfDeviances } from "../../src/engine/functions/glm-tail-math.ts";

const ULP_OF_Q = 2 ** -62;
const Q = 2 ** -10;
// A share's step at μ near 1, and half of it.
const STEP = 2 ** -53;
const HALF_STEP = 2 ** -54;
// A fitted share a few of its ulps off the observed one, as η's rounding leaves it at an exact fit.
const NOISY_Q = Q + 4 * ULP_OF_Q;
// A predictor's rounding past that noise, as where the slope cancels most of the constant.
const CANCELLED_ROUNDING = 2 ** -56;

const row = (failure: number): { ys: number[]; failures: number[]; weights: number[] } => ({ ys: [1 - failure], failures: [failure], weights: [1] });

// A second row below ½, its mean a step off its share, so the fit is not exact as μ reads it.
const QUARTER = 0.25;
const QUARTER_STEP = 2 ** -54;
const withOffRow = (failure: number): { ys: number[]; failures: number[]; weights: number[] } => ({
  ys: [1 - failure, QUARTER],
  failures: [failure, 1 - QUARTER],
  weights: [1, 1],
});
const OFF_MEAN = QUARTER + QUARTER_STEP;

describe("fittedTails", () => {
  it("keeps main's arithmetic at an exact fit whose q is off only within the predictor's rounding", () => {
    const tails = fittedTails(withOffRow(Q), [NOISY_Q, 1 - OFF_MEAN], [1 - Q, OFF_MEAN], [CANCELLED_ROUNDING, 0]);
    assert.deepEqual(tails, [undefined, undefined]);
  });

  it("takes q − f where y − μ lost it and the predictor's rounding is below it", () => {
    const tails = fittedTails(withOffRow(Q), [NOISY_Q, 1 - OFF_MEAN], [1 - Q, OFF_MEAN], [0, 0]);
    assert.deepEqual(tails, [{ observed: Q, fitted: NOISY_Q }, undefined]);
  });

  it("keeps main's arithmetic where every mean is its row's share, q's distance then the coefficients' error", () => {
    assert.deepEqual(fittedTails(row(Q), [NOISY_Q], [1 - Q], [0]), [undefined]);
  });

  it("decides once for the rows sharing a fitted share, either side of a mean between two doubles", () => {
    const failures = [Q, Q - STEP, Q - HALF_STEP];
    const data = { ys: failures.map((failure) => 1 - failure), failures, weights: [1, 1, 1] };
    const shared = Q - HALF_STEP;
    const tails = fittedTails(data, [shared, shared, shared], [1 - Q, 1 - Q, 1 - Q], [0, 0, 0]);
    assert.deepEqual(
      tails,
      failures.map((observed) => ({ observed, fitted: shared })),
    );
  });

  it("keeps main's arithmetic below a half", () => {
    const data = { ys: [0.25], failures: [0.75], weights: [1] };
    assert.deepEqual(fittedTails(data, [0.75 + HALF_STEP], [0.25], [0]), [undefined]);
  });
});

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
});

describe("tailedHalfDeviances", () => {
  it("takes a zero-success row's success side as T·μ", () => {
    const [trials, mean] = [10, 0.6];
    const tails = { observed: 1, fitted: 1 - mean, residual: -mean };
    const expected = trials * mean + trials * (Math.log(1 / (1 - mean)) - mean);
    assert.ok(Math.abs(tailedHalfDeviances(0, mean, trials, tails) - expected) < Number.EPSILON * expected);
  });
});
