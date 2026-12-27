/**
 * A Poisson log fit's per-row terms from η where the mean is below the normal doubles: closed forms at a mean rounded
 * to 0, and the mean's own forms wherever it is a normal double or the count is 0.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { countHalfDeviance, countLogTerm, countPearsonPart } from "../../src/engine/functions/count-eta-terms-math.ts";
import { deviance, poissonLogTerm } from "../../src/engine/functions/binomialTerm.ts";

const RELATIVE = 1e-15;
const isNear = (actual: number, expected: number): boolean => Math.abs(actual - expected) <= RELATIVE * Math.abs(expected);
// e^η rounds to 0 here, so only η carries the row.
const FAR_ETA = -800;
const HALF = 0.5;
// ln Γ(3/2) = ln(√π / 2).
const LOG_GAMMA_THREE_HALVES = Math.log(Math.sqrt(Math.PI) / 2);
// ln Γ(1 + y) → −γy as y → 0.
const EULER_GAMMA = 0.5772156649015329;

describe("count terms from the linear predictor", () => {
  it("gives y·η − ln Γ(y + 1) for the log-likelihood where the mean rounds to 0", () => {
    assert.equal(countLogTerm(1, 0, FAR_ETA), FAR_ETA);
    assert.ok(isNear(countLogTerm(HALF, 0, FAR_ETA), HALF * FAR_ETA - LOG_GAMMA_THREE_HALVES));
    assert.ok(isNear(countLogTerm(1e-300, 0, FAR_ETA), 1e-300 * (FAR_ETA + EULER_GAMMA)));
  });

  it("gives y·(ln y − η) − y for half the deviance where the mean rounds to 0", () => {
    assert.equal(countHalfDeviance(1, 0, FAR_ETA), -FAR_ETA - 1);
    assert.ok(isNear(countHalfDeviance(HALF, 0, FAR_ETA), HALF * (Math.log(HALF) - FAR_ETA) - HALF));
  });

  it("gives y²·e^(−η) − 2y for Pearson's part, as one exponential, and +∞ where that passes the doubles", () => {
    assert.ok(isNear(countPearsonPart(1e-300, 0, FAR_ETA), Math.exp(2 * Math.log(1e-300) - FAR_ETA) - 2e-300));
    assert.equal(countPearsonPart(1, 0, FAR_ETA), Number.POSITIVE_INFINITY);
  });

  it("uses the mean's own forms where the mean is a normal double or the count is 0", () => {
    [
      [3, 2.5],
      [1e-300, 1e-305],
      [0, 1e-320],
      [0, 0],
    ].forEach(([y = 0, mean = 0]) => {
      const eta = Math.log(mean);
      assert.equal(countLogTerm(y, mean, eta), poissonLogTerm(y, mean));
      assert.equal(countHalfDeviance(y, mean, eta), y === 0 ? mean : deviance(y, mean));
    });
    assert.equal(countPearsonPart(0, 1e-320, Math.log(1e-320)), 1e-320);
    assert.equal(countPearsonPart(3, 2.5, Math.log(2.5)), (0.5 * 0.5) / 2.5);
  });
});
