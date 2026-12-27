// GLM's binomial identity fit retried on its other side where its fitted means sit nearer their far edge: a row with
// no successes keeps the fit on the successes, though every fitted mean is within one failure of 1.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { complementedSide, nearerFarEdge } from "../../src/engine/functions/glm-complement-math.ts";
import { nearestOf, ratio } from "../../src/engine/functions/exactRational.ts";

const FORMULA = '=GLM(A1:A3,B1:B3,"binomial","identity",FALSE,,,C1:C3)';
// #677's rows (successes, x, trials): one failure in all the trials, beside a row with none of its one trial.
const MANY_TRIALS = 800000000000000;
const ONE_FAILURE_ROWS = [
  [0, 1, 1],
  [MANY_TRIALS, 1, MANY_TRIALS],
  [1, 1, 1],
];
const COMPLEMENTED_ROWS = ONE_FAILURE_ROWS.map(([successes = 0, x = 0, trials = 0]) => [trials - successes, x, trials]);
const TOTAL_TRIALS = MANY_TRIALS + 2;
// The fitted mean is 1 − 1/N exactly, so its SE is √((N − 1)/N)/N and Pearson's χ² is N, N the total trials.
const EXPECTED_SE = Math.sqrt((TOTAL_TRIALS - 1) / TOTAL_TRIALS) / TOTAL_TRIALS;
const EXPECTED_PEARSON = TOTAL_TRIALS;
// The SE's square root and quotients round a few times; Pearson's sum rounds once per row.
const RELATIVE_TOLERANCE = 1e-14;
const COEFFICIENT_ROW = 1;
const PEARSON_ROW = 4;
const isNear = (value: unknown, reference: number): boolean => typeof value === "number" && Math.abs(value - reference) <= RELATIVE_TOLERANCE * reference;

describe("GLM's binomial identity fit whose fitted means sit near 1 beside a row without successes", () => {
  const table = spilledBeside(FORMULA, ONE_FAILURE_ROWS);
  const complemented = spilledBeside(FORMULA, COMPLEMENTED_ROWS);

  it("rounds the coefficient once from the counts", () => {
    assert.equal(table[COEFFICIENT_ROW]?.[1], nearestOf(ratio(BigInt(TOTAL_TRIALS - 1), BigInt(TOTAL_TRIALS)), 0));
  });

  it("gives the standard error and Pearson's χ² of the exact fitted mean", () => {
    assert.ok(isNear(table[COEFFICIENT_ROW]?.[2], EXPECTED_SE), String(table[COEFFICIENT_ROW]?.[2]));
    assert.ok(isNear(table[PEARSON_ROW]?.[1], EXPECTED_PEARSON), String(table[PEARSON_ROW]?.[1]));
  });

  it("gives the complemented input's standard error and Pearson's χ²", () => {
    assert.equal(table[COEFFICIENT_ROW]?.[2], complemented[COEFFICIENT_ROW]?.[2]);
    assert.equal(table[PEARSON_ROW]?.[1], complemented[PEARSON_ROW]?.[1]);
  });
});

describe("nearerFarEdge", () => {
  it("is true only where the smallest distance to 1 is below the smallest mean", () => {
    assert.equal(nearerFarEdge([0.5, 1 - 2 ** -40]), true);
    assert.equal(nearerFarEdge([2 ** -40, 1 - 2 ** -40]), false);
    assert.equal(nearerFarEdge([0.25, 0.75]), false);
    assert.equal(nearerFarEdge([0.5]), false);
  });

  it("is false without means", () => {
    assert.equal(nearerFarEdge([]), false);
  });
});

describe("complementedSide", () => {
  it("reflects rows without successes too, through the constant column", () => {
    assert.deepEqual(complementedSide([0, 3], [2, 4], [[1, 1]]), { failures: [1, 1 / 4], constant: { column: 0, entry: 1 } });
  });

  it("is null without a constant column or where a row's failures are not exact", () => {
    assert.equal(complementedSide([1, 3], [2, 4], [[1, 2]]), null);
    assert.equal(complementedSide([0.1, 3], [2 ** 60, 4], [[1, 1]]), null);
  });
});
