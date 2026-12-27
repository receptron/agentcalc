// The tails a binomial log-link fit's summary takes: where q − f holds the residual y − μ lost, decided once per fitted
// share and never within the predictor's rounding; and a group's residuals from its shares' differences about its mean.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { centeredTails, fittedTails, groupMaxima } from "../../src/engine/functions/glm-summary-tails-math.ts";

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

describe("fittedTails", () => {
  it("keeps main's arithmetic at an exact fit whose q is off only within the predictor's rounding", () => {
    assert.deepEqual(fittedTails(row(Q), [NOISY_Q], [1 - Q], [CANCELLED_ROUNDING]), [undefined]);
  });

  it("takes q − f where y − μ lost it and the predictor's rounding is below it", () => {
    assert.deepEqual(fittedTails(row(Q), [NOISY_Q], [1 - Q], [0]), [{ observed: Q, fitted: NOISY_Q }]);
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

describe("centeredTails", () => {
  it("gives each row's residual from the shares' differences, the mean's own rounding kept", () => {
    const data = { ys: [1 - Q, 1 - Q + STEP], failures: [Q, Q - STEP], weights: [1, 1] };
    const tails = centeredTails(data, Q - HALF_STEP);
    assert.deepEqual(
      tails.map((tail) => tail.residual),
      [-HALF_STEP, HALF_STEP],
    );
  });

  it("weights each difference by its row's weight", () => {
    const data = { ys: [1 - Q, 1 - Q + STEP], failures: [Q, Q - STEP], weights: [1, 3] };
    const [first] = centeredTails(data, Q - STEP);
    assert.equal(first?.residual, -(STEP * 3) / 4);
  });
});

describe("groupMaxima", () => {
  it("gives each group of equal design rows its own weighted mean where the groups are as many as the coefficients", () => {
    const failures = [Q, Q - STEP, 2 * Q, 2 * Q - STEP];
    const data = { ys: failures.map((failure) => 1 - failure), failures, weights: [1, 1, 1, 1] };
    const design = [
      [1, 1, 1, 1],
      [0, 0, 1, 1],
    ];
    const maxima = groupMaxima(data, design, 2);
    assert.deepEqual(
      maxima?.map((maximum) => maximum.failure),
      [Q - HALF_STEP, Q - HALF_STEP, 2 * Q - HALF_STEP, 2 * Q - HALF_STEP],
    );
  });

  it("is null where the fit is not saturated over its groups, or without failure shares", () => {
    const data = { ys: [0.9, 0.8, 0.7], failures: [0.1, 0.2, 0.3], weights: [1, 1, 1] };
    const design = [
      [1, 1, 1],
      [0, 1, 2],
    ];
    assert.equal(groupMaxima(data, design, 2), null);
    assert.equal(groupMaxima({ ys: data.ys, weights: data.weights }, [[1, 1, 1]], 1), null);
  });
});
