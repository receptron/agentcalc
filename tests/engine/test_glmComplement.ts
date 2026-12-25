// Which side of a binomial identity fit near its edges is fitted, and how the failures' coefficients map back.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { constantOnlyCoefficient, failureSide, successCoefficients } from "../../src/engine/functions/glm-complement-math.ts";

const TRIALS = 1e15;
const ONES = [1, 1, 1];
const XS = [0, 1, 2];

describe("the side a binomial identity fit is taken on", () => {
  it("takes the failures, from the counts, where a row is nearer all its trials than any row is to none", () => {
    const sided = failureSide([TRIALS - 1, 3e14, 4e14], [TRIALS, TRIALS, TRIALS], [ONES, XS]);
    assert.deepEqual(sided, { failures: [1 / TRIALS, 0.7, 0.6], constant: { column: 0, entry: 1 } });
  });

  it("keeps the successes where a row is as near none as any is to all, or nearer", () => {
    assert.equal(failureSide([1, 3e14, TRIALS - 1], [TRIALS, TRIALS, TRIALS], [ONES, XS]), null);
    assert.equal(failureSide([2, 1, 3], [4, 4, 4], [ONES, XS]), null);
    assert.equal(failureSide([0, 4, 2], [4, 4, 4], [ONES, XS]), null);
  });

  it("keeps the successes where some row's trials less its successes would round", () => {
    const trials = 2 ** 53;
    const rows = [trials, trials, trials];
    assert.equal(failureSide([2 ** 51 + 0.5, trials - 1, trials - 1], rows, [ONES, XS]), null);
    assert.notEqual(failureSide([2 ** 51, trials - 1, trials - 1], rows, [ONES, XS]), null);
  });

  it("keeps the successes past 2^53 trials, where exact failures can still round to one share", () => {
    const trials = 1.5 * 2 ** 112;
    assert.equal(failureSide([2 ** 111, trials - 2 ** 60, trials - 2 ** 60], [trials, trials, trials], [ONES, XS]), null);
  });

  it("leaves out failure shares of 0, so a row of all successes beside rows near none keeps the successes", () => {
    const trials = 61 * 2 ** 47;
    assert.equal(failureSide([9, 8, 1], [trials, trials, 1], [ONES, XS]), null);
  });

  it("keeps the successes where some row has none, whose fitted mean can sit near 0", () => {
    assert.equal(failureSide([0, TRIALS - 1, 3e14], [TRIALS, TRIALS, TRIALS], [ONES, XS]), null);
    assert.notEqual(failureSide([2, TRIALS - 1, 3e14], [TRIALS, TRIALS, TRIALS], [ONES, XS]), null);
  });

  it("keeps the successes where the design has no constant column", () => {
    assert.equal(failureSide([TRIALS - 1, 3e14, 4e14], [TRIALS, TRIALS, TRIALS], [XS]), null);
    assert.equal(failureSide([3, 3], [4, 4], []), null);
  });

  it("finds a constant column wherever it is and whatever its entry", () => {
    const sided = failureSide([3, 3, 3], [4, 4, 4], [XS, [7, 7, 7]]);
    assert.deepEqual(sided?.constant, { column: 1, entry: 7 });
  });

  it("reads a row without trials as one trial, and has nothing to choose among no rows", () => {
    assert.equal(failureSide([0.2, 0.5], [], [[1, 1]]), null);
    assert.deepEqual(failureSide([0.9, 0.5], [], [[1, 1]])?.failures, [1 - 0.9, 0.5]);
    assert.equal(failureSide([], [], [[]]), null);
  });
});

// The nearest double to 1/3 − 1/(3·2^53), by exact rational arithmetic; 1/3 rounded first gives the double below it.
const ONE_THIRD_LESS_A_THIRD_ULP = 0.3333333333333333;

describe("the successes' coefficients from the failures'", () => {
  it("negates every slope and takes the constant's 1/entry less the failures' constant", () => {
    assert.deepEqual(successCoefficients([0.25, -0.5, 2], { column: 0, entry: 1 }), [0.75, 0.5, -2]);
    assert.deepEqual(successCoefficients([0.5, 0.25], { column: 1, entry: 4 }), [-0.5, 0]);
  });

  it("rounds the constant once, keeping a failures' constant far below 1/entry", () => {
    assert.deepEqual(successCoefficients([1 / (3 * 2 ** 53)], { column: 0, entry: 3 }), [ONE_THIRD_LESS_A_THIRD_ULP]);
  });

  it("takes a constant-only fit's coefficient from its count totals over the entry", () => {
    const trials = 7205759403792793;
    assert.equal(constantOnlyCoefficient([trials - 2, trials - 2], [trials, trials], 1), 0.9999999999999997);
    assert.equal(constantOnlyCoefficient([3, 1], [4, 4], 2), 0.25);
    assert.equal(constantOnlyCoefficient([1], [], 4), 0.25);
    assert.equal(constantOnlyCoefficient([2 ** 53, 1], [1, 0], 1), 2 ** 53);
    assert.equal(constantOnlyCoefficient([2 ** 53, 3], [1, 0], 1), 2 ** 53 + 4);
    assert.equal(constantOnlyCoefficient([3, 1], [4, 4], -2), -0.25);
    const copies = Array.from({ length: 640 }, () => 2 ** 53 - 1);
    assert.equal(
      constantOnlyCoefficient(
        copies.map((trials) => trials - 1),
        copies,
        1,
      ),
      0.9999999999999999,
    );
  });

  it("gives back the failures' coefficients when applied twice", () => {
    const constant = { column: 1, entry: 2 };
    assert.deepEqual(successCoefficients(successCoefficients([0.125, 0.375], constant), constant), [0.125, 0.375]);
  });
});
