/** The data DIST.FIT's shaped searches climb on: numpy's mean and std where the std is a double, and the same found on
 *  the data scaled by a power of two where the plain std of finite data overflows. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { numpyMean, numpyStd } from "../../src/engine/functions/numpy-sum.ts";
import { sampleStandardised } from "../../src/engine/functions/sampleStandardised.ts";
import { timesPowerOfTwo } from "../../src/engine/functions/scaledNumber.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { seededRandom, type Random } from "./seededRandom.ts";

const TRIALS = 500;
const MOST_VALUES = 30;
// Values within ±2^VALUE_EXPONENT, shifted by 2^k with k from OVERFLOWING_SHIFT up to the largest that stays finite.
const VALUE_EXPONENT = 3;
const OVERFLOWING_SHIFT = 512;
const LARGEST_SHIFT = 1019;
const seed = Number(process.env["SAMPLE_STANDARDISED_SEED"] ?? Date.now() % 1_000_000);

const sampleOf = (random: Random): number[] =>
  Array.from({ length: 2 + Math.floor(random() * MOST_VALUES) }, () => (random() - 0.5) * 2 ** Math.floor(random() * 2 * VALUE_EXPONENT - VALUE_EXPONENT));

describe("sampleStandardised where numpy's std is a double", () => {
  it(`is (x − mean) / std by numpy's own arithmetic, about the mean or a given centre (seed ${seed})`, () => {
    const random = seededRandom(seed);
    Array.from({ length: TRIALS }).forEach(() => {
      const values = sampleOf(random).map((x) => x * 2 ** Math.floor(random() * 200 - 100));
      const about = random() < 0.5 ? null : (values[0] ?? 0);
      const [centre, spread] = [about ?? numpyMean(values), numpyStd(values)];
      const expected = spread > 0 ? { values: values.map((x) => (x - centre) / spread), centre, spread } : null;
      assert.deepEqual(sampleStandardised(values, about), expected, `seed ${seed}: ${JSON.stringify(values)}`);
    });
  });

  it("is null for no spread, a value that is not finite, or no values", () => {
    [
      [5, 5, 5],
      [1e308, 1e308],
      [-1e308, -1e308],
      [Number.NaN, 1],
      [Number.POSITIVE_INFINITY, 1],
      [Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY],
      [],
    ].forEach((values) => assert.equal(sampleStandardised(values), null, JSON.stringify(values)));
  });
});

describe("sampleStandardised where the plain std of finite data overflows", () => {
  it(`is the unshifted sample's, its centre and spread shifted by the same power (seed ${seed})`, () => {
    const random = seededRandom(seed);
    const checked = Array.from({ length: TRIALS }).filter(() => {
      const values = sampleOf(random);
      const shift = OVERFLOWING_SHIFT + Math.floor(random() * (LARGEST_SHIFT - OVERFLOWING_SHIFT));
      const shifted = values.map((x) => timesPowerOfTwo(x, shift));
      const unshifted = sampleStandardised(values);
      if (unshifted === null || Number.isFinite(numpyStd(shifted))) return false;
      const expected = { values: unshifted.values, centre: timesPowerOfTwo(unshifted.centre, shift), spread: timesPowerOfTwo(unshifted.spread, shift) };
      assert.deepEqual(sampleStandardised(shifted), expected, `seed ${seed}: ${JSON.stringify(values)} by 2^${shift}`);
      return true;
    });
    assert.ok(checked.length > TRIALS / 2, `${checked.length} of ${TRIALS} overflowed`);
  });

  it("keeps a given centre, and finds a spread for the issue's sample, whose range is no double", () => {
    const sample = [-1e308, 0, 0, 0, 0, 0, 1e308];
    assert.equal(numpyStd(sample), Number.POSITIVE_INFINITY);
    const about = sampleStandardised(sample, 1e300);
    assert.equal(about?.centre, 1e300);
    const free = sampleStandardised(sample);
    assert.ok(free !== null && Number.isFinite(free.spread) && free.values.every(Number.isFinite), JSON.stringify(free));
  });
});

describe("DIST.FIT on a sample whose spread overflows", () => {
  it("fits truncnorm with the cut and loglik of the same sample shifted down by a power of two", () => {
    const unit = [-1, 0, 0, 0, 0, 0, 1];
    const shift = 1023;
    const fitOf = (sample: number[]): number[] =>
      spilledBeside(
        '=DIST.FIT(A1:A7, "truncnorm")',
        sample.map((x) => [x]),
      ).map((row) => Number(row[1]));
    const [a, b, loc = Number.NaN, scale = Number.NaN, loglik = Number.NaN] = fitOf(unit.map((x) => timesPowerOfTwo(x, shift)));
    const [unitA, unitB, unitLoc = Number.NaN, unitScale = Number.NaN, unitLoglik = Number.NaN] = fitOf(unit);
    assert.deepEqual([a, b, loc, scale], [unitA, unitB, timesPowerOfTwo(unitLoc, shift), timesPowerOfTwo(unitScale, shift)]);
    assert.ok(Math.abs(loglik - (unitLoglik - unit.length * shift * Math.LN2)) < 1e-9 * Math.abs(loglik), `${loglik} ${unitLoglik}`);
  });
});
