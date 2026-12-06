// MROUND's step count: a quotient at a half, or just under it by Excel's tolerance, rounds up; one
// further below rounds down. Checked on fixed points and on generated quotients around a half.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { nearestWholeStep, roundToMultiple } from "../../src/engine/functions/integer-math.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";

const TOLERANCE = 5e-15;
const SEED = 20261207;
const SAMPLES = 20000;
const UNIT_BELOW_HALF = 2 ** -54;

/** A small deterministic generator, so a failure names the quotient it failed on. */
const generator = (seed: number): (() => number) => {
  const state = { value: seed };
  return () => {
    state.value = (state.value * 1103515245 + 12345) % 2147483648;
    return state.value / 2147483648;
  };
};

describe("nearestWholeStep", () => {
  it("rounds a half and the quotients just under it up", () => {
    assert.equal(nearestWholeStep(0.5), 1);
    assert.equal(nearestWholeStep(0.145 / 0.01), 15);
    assert.equal(nearestWholeStep(0.5 - 90 * UNIT_BELOW_HALF), 1);
    assert.equal(nearestWholeStep(14.5 - 2 ** -48), 15);
  });

  it("rounds quotients further below a half down", () => {
    assert.equal(nearestWholeStep(6.05 / 0.1), 60);
    assert.equal(nearestWholeStep(1.005 / 0.01), 100);
    assert.equal(nearestWholeStep(0.5 - 91 * UNIT_BELOW_HALF), 0);
    assert.equal(nearestWholeStep(14.5 - 3 * 2 ** -49), 14);
    assert.equal(nearestWholeStep(0.49999999999999), 0);
  });

  it("keeps whole, tiny, huge and overflowing quotients", () => {
    assert.equal(nearestWholeStep(0), 0);
    assert.equal(nearestWholeStep(7), 7);
    assert.equal(nearestWholeStep(Number.MIN_VALUE), 0);
    assert.equal(nearestWholeStep(1e101), 1e101);
    assert.equal(nearestWholeStep(Number.POSITIVE_INFINITY), Number.POSITIVE_INFINITY);
  });

  it(`agrees with plain rounding outside the tolerance band and rounds up inside it (seed ${SEED})`, () => {
    const next = generator(SEED);
    Array.from({ length: SAMPLES }, () => Math.floor(next() * 1000) + (next() - 0.5) * 4 * TOLERANCE + 0.5).forEach((quotient) => {
      const belowHalf = Math.floor(quotient) + 0.5 - quotient;
      const inBand = belowHalf > 0 && belowHalf <= TOLERANCE;
      assert.equal(nearestWholeStep(quotient), inBand ? Math.ceil(quotient) : Math.round(quotient), `quotient ${quotient}`);
    });
  });
});

describe("MROUND keeps its sign and domain rules around the half", () => {
  it("rounds negative pairs as their magnitudes", () => {
    assert.equal(roundToMultiple(-0.145, -0.01), -0.15);
    assert.equal(roundToMultiple(-6.05, -0.1), -6);
  });

  it("answers #NUM! for opposite signs and 0 for a zero argument", () => {
    assert.equal(roundToMultiple(0.145, -0.01), NUM_ERROR);
    assert.equal(roundToMultiple(-0.145, 0.01), NUM_ERROR);
    assert.equal(roundToMultiple(0.145, 0), 0);
    assert.equal(roundToMultiple(0, 0.01), 0);
  });
});
