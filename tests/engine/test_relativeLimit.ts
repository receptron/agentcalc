// isWithinRelativeLimit: whether a scaled error bound is at most a share of the scaled size it bounds, the check the
// TAYLOR recurrences share. Generated sizes print their seed (rerun with RELATIVE_LIMIT_SEED=<seed>).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isWithinRelativeLimit, type ScaledNumber } from "../../src/engine/functions/scaledNumber.ts";
import { forTrials } from "./seededRandom.ts";

const LIMIT = 2 ** -40;
const SEED = Number(process.env["RELATIVE_LIMIT_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 500;
const EXPONENT_SPAN = 4000;
const SHIFT_SPAN = 60;
const scaled = (mantissa: number, exponent = 0): ScaledNumber => ({ mantissa, exponent });

describe(`isWithinRelativeLimit (seed ${SEED}; rerun with RELATIVE_LIMIT_SEED=${SEED})`, () => {
  it("passes an exact 0 bound, even on a size of 0, and refuses any other bound on a size of 0", () => {
    assert.equal(isWithinRelativeLimit(scaled(0), scaled(0), LIMIT), true);
    assert.equal(isWithinRelativeLimit(scaled(5), scaled(0), LIMIT), true);
    assert.equal(isWithinRelativeLimit(scaled(0), scaled(1e-300), LIMIT), false);
  });

  it("refuses a size or a bound that is not finite", () => {
    [Number.NaN, Infinity, -Infinity].forEach((bad) => {
      assert.equal(isWithinRelativeLimit(scaled(bad), scaled(0), LIMIT), false);
      assert.equal(isWithinRelativeLimit(scaled(1), scaled(bad), LIMIT), false);
    });
  });

  it("compares the bound with the limit times the size's magnitude, the boundary included", () => {
    assert.equal(isWithinRelativeLimit(scaled(1), scaled(LIMIT), LIMIT), true);
    assert.equal(isWithinRelativeLimit(scaled(-1), scaled(LIMIT), LIMIT), true);
    assert.equal(isWithinRelativeLimit(scaled(-1), scaled(2 * LIMIT), LIMIT), false);
    assert.equal(isWithinRelativeLimit(scaled(1), scaled(LIMIT * (1 + Number.EPSILON)), LIMIT), false);
    assert.equal(isWithinRelativeLimit(scaled(1), scaled(LIMIT), LIMIT / 2), false);
  });

  it("weighs the bound's exponent against the size's", () => {
    const BIG_EXPONENT = 1500;
    const limitExponent = Math.log2(LIMIT);
    assert.equal(isWithinRelativeLimit(scaled(1, BIG_EXPONENT), scaled(1, BIG_EXPONENT + limitExponent), LIMIT), true);
    assert.equal(isWithinRelativeLimit(scaled(1, BIG_EXPONENT), scaled(1, BIG_EXPONENT + limitExponent + 1), LIMIT), false);
  });

  it("reads the exponents apart from the mantissas, so sizes past the doubles compare as their values do", () => {
    forTrials(SEED, TRIALS, (random) => {
      const exponent = Math.floor((random() - 0.5) * EXPONENT_SPAN);
      const share = 2 ** Math.floor((random() - 0.5) * 2 * 60);
      const size = scaled(1 + random(), exponent);
      const shift = Math.floor((random() - 0.5) * 2 * SHIFT_SPAN);
      const bound = scaled(size.mantissa * share * 2 ** -shift, exponent + shift);
      assert.equal(isWithinRelativeLimit(size, bound, LIMIT), share <= LIMIT, `share ${share} at 2^${exponent}, bound shifted ${shift}`);
    });
  });
});
