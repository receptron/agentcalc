// ln Γ(x) less Stirling's formula below the series' range, and the logit density's Stirling form beside one huge shape
// (#1039): BAYES.ABTEST's probability takes that form from a smaller shape of 3, where the series diverges.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { largeShapeLogitDensity } from "../../src/engine/functions/distribution-families-math.ts";
import { exactLambda } from "../../src/engine/functions/exactLambda.ts";
import { logBeta, STIRLING_FROM, stirlingCorrection, stirlingRemainder } from "../../src/engine/functions/special-functions.ts";

const SMALLEST = 3;
const LARGEST = 14;
const STEP = 0.125;
// δ(x) − δ(x + 1) = (x + ½)·ln(1 + 1/x) − 1, from ln Γ(x + 1) = ln Γ(x) + ln x: each side to a few ulps of its terms.
const RECURRENCE_ROUNDING = 64 * Number.EPSILON;
// The direct density's exponent, a few ulps of its largest term, against the Stirling form's few ulps of its own.
const DENSITY_ROUNDING = 1e-13;
const SPREADS = [-3, -1, 0, 1, 3];
const grid = Array.from({ length: (LARGEST - SMALLEST) / STEP + 1 }, (_, k) => SMALLEST + k * STEP);

describe("stirlingRemainder", () => {
  it("is the series itself from STIRLING_FROM", () => {
    grid.filter((x) => x >= STIRLING_FROM).forEach((x) => assert.equal(stirlingRemainder(x), stirlingCorrection(x), `x = ${x}`));
  });

  it("keeps ln Γ's recurrence below the series' range and across its edge", () => {
    grid.forEach((x) => {
      const step = (x + 0.5) * Math.log1p(1 / x) - 1;
      const error = Math.abs(stirlingRemainder(x) - stirlingRemainder(x + 1) - step);
      assert.ok(error <= RECURRENCE_ROUNDING, `x = ${x}: off by ${error}`);
    });
  });
});

describe("largeShapeLogitDensity beside a smaller shape from 3", () => {
  const direct = (x: number, alpha: number, beta: number): number => Math.exp(alpha * Math.log(x) + beta * Math.log1p(-x) - logBeta(alpha, beta));
  const shapes = [
    [3, 3],
    [3, 40],
    [7.5, 20],
    [60, 4],
    [250, 9],
  ];
  // The mean and a few spreads either side, where the density is far from underflow.
  const pointsAbout = (alpha: number, beta: number): number[] => {
    const mean = alpha / (alpha + beta);
    const spread = Math.sqrt((mean * (1 - mean)) / (alpha + beta + 1));
    return SPREADS.map((k) => mean + k * spread).filter((x) => x > 0 && x < 1);
  };
  it("agrees with the density's direct form where that form keeps its digits", () => {
    shapes.forEach(([alpha = 1, beta = 1]) =>
      pointsAbout(alpha, beta).forEach((x) => {
        const stirling = largeShapeLogitDensity(alpha, beta, exactLambda(alpha, beta, x, 1 - x));
        const expected = direct(x, alpha, beta);
        assert.ok(Math.abs(stirling - expected) <= DENSITY_ROUNDING * expected, `Beta(${alpha}, ${beta}) at ${x}: ${stirling} vs ${expected}`);
      }),
    );
  });
});
