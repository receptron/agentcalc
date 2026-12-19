/**
 * e^(−x²) for every finite x from 1 up, the far end included: above half the largest double the split's 2·high is ∞,
 * and an exact split (low = 0) once made the answer NaN, so ERF and ERFC answered #NUM! there.
 * Rerun with EXP_MINUS_SQUARE_SEED=<seed>.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { erf, erfc, expMinusSquare } from "../../src/engine/functions/engineering-math.ts";
import { expectAll } from "./formulaAnswers.ts";
import { forTrials, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["EXP_MINUS_SQUARE_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 20_000;
const SPLIT_BITS = 26;
const LARGEST_EXPONENT = 1023;
// Past this, e^(−x²) is subnormal and holds fewer digits than a relative bound allows.
const NORMAL_UNTIL = 26.6;
const HALF_LARGEST = Number.MAX_VALUE / 2;
const EXACT_SPLIT_ABOVE_HALF = 1.1235582092889474e308;

/** A double above half the largest whose top bits fit the split, so its low part is exactly 0. */
const exactSplitAboveHalf = (random: Random): number => Math.trunc((1 + random()) * 2 ** (SPLIT_BITS - 1)) * 2 ** (LARGEST_EXPONENT - SPLIT_BITS + 1);
/** Any double above half the largest. */
const aboveHalf = (random: Random): number => HALF_LARGEST + random() * HALF_LARGEST;
/** A double from 1 to where e^(−x²) stops being a normal double. */
const ordinary = (random: Random): number => 1 + random() * (NORMAL_UNTIL - 1);

describe(`expMinusSquare (seed ${SEED})`, () => {
  it("answers 0 above half the largest double, the exact split included", () => {
    forTrials(SEED, TRIALS, (random) => {
      [exactSplitAboveHalf(random), aboveHalf(random)].forEach((x) => {
        assert.equal(expMinusSquare(x), 0, String(x));
        assert.equal(erf(x), 1, String(x));
        assert.equal(erf(-x), -1, String(x));
        assert.equal(erfc(x), 0, String(x));
        assert.equal(erfc(-x), 2, String(x));
      });
    });
  });

  it("stays within a few units of e^(−x²) where that is a normal double", () => {
    forTrials(SEED, TRIALS, (random) => {
      const x = ordinary(random);
      const value = expMinusSquare(x);
      assert.ok(value >= 0 && value <= 1, String(x));
      const expected = Math.exp(-x * x);
      // Math.exp(−x·x) itself loses digits in proportion to x², which bounds the comparison.
      assert.ok(Math.abs(value - expected) <= expected * x * x * Number.EPSILON * 4, String(x));
    });
  });

  it("is NaN for NaN", () => {
    assert.ok(Number.isNaN(expMinusSquare(Number.NaN)));
  });
});

describe("ERF and ERFC at an exact split above half the largest double", () => {
  it("answer 1 and 0, not #NUM!", () => {
    expectAll([
      [`=ERF(${EXACT_SPLIT_ABOVE_HALF})`, 1],
      [`=ERFC(${EXACT_SPLIT_ABOVE_HALF})`, 0],
      [`=ERF.PRECISE(${EXACT_SPLIT_ABOVE_HALF})`, 1],
      [`=ERFC.PRECISE(${EXACT_SPLIT_ABOVE_HALF})`, 0],
      [`=ERF(-${EXACT_SPLIT_ABOVE_HALF})`, -1],
      [`=ERFC(-${EXACT_SPLIT_ABOVE_HALF})`, 2],
      [`=ERF(0,${EXACT_SPLIT_ABOVE_HALF})`, 1],
    ]);
  });
});
