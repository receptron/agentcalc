// twoSum, the one error-free sum the engine shares, against the exact dyadic oracle (exactDyadic.ts), which shares no
// code with the engine. Generated cases print their seed; rerun one with TWO_SUM_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { dyadicOf, roundedToDouble, type Dyadic } from "./exactDyadic.ts";
import { anyDouble, forTrials, type Random } from "./seededRandom.ts";
import { twoSum } from "../../src/engine/functions/double-double-math.ts";

const SEED = Number(process.env["TWO_SUM_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 2000;
// Exponents to ±1023 reach both ends of the range; the sum's overflow is checked separately.
const SPREAD = 1023;
const SUBNORMAL_LIMIT = 2 ** -1022;

/** a + b exactly, on the smaller of their powers. */
function exactSum(values: readonly number[]): Dyadic {
  const parts = values.map(dyadicOf);
  const power = Math.min(...parts.map((part) => part.power));
  return { integer: parts.reduce((total, part) => total + (part.integer << BigInt(part.power - power)), 0n), power };
}

const sameValue = (left: Dyadic, right: Dyadic): boolean => {
  const power = Math.min(left.power, right.power);
  return left.integer << BigInt(left.power - power) === right.integer << BigInt(right.power - power);
};

/** A pair drawn across the range: wide apart, one ulp apart, cancelling, or subnormal. */
function anyPair(random: Random): [number, number] {
  const p = anyDouble(random, SPREAD);
  const choice = random();
  if (choice < 0.25) return [p, -p * (1 + (random() - 0.5) * 2 ** -50)];
  if (choice < 0.5) return [p, anyDouble(random, SPREAD) * 2 ** -60 * p];
  if (choice < 0.75) return [(random() - 0.5) * SUBNORMAL_LIMIT, (random() - 0.5) * SUBNORMAL_LIMIT];
  return [p, anyDouble(random, SPREAD)];
}

describe(`twoSum (seed ${SEED})`, () => {
  it("answers the rounded sum and its exact rounding error, so the two add back to p + q exactly", () =>
    forTrials(SEED, TRIALS, (random) => {
      const [p, q] = anyPair(random);
      if (!Number.isFinite(p + q)) return;
      const [sum, error] = twoSum(p, q);
      const exact = exactSum([p, q]);
      assert.equal(sum, roundedToDouble(exact), `${p} + ${q}, seed ${SEED}`);
      assert.ok(sameValue(exactSum([sum, error]), exact), `${p} + ${q}, seed ${SEED}`);
    }));

  it("leaves no error where the sum is exact, and passes an infinite sum on as it stands", () => {
    assert.deepEqual(twoSum(1, 2 ** -52), [1 + 2 ** -52, 0]);
    assert.deepEqual(twoSum(0, -0), [0, 0]);
    const [sum] = twoSum(Number.MAX_VALUE, Number.MAX_VALUE);
    assert.equal(sum, Number.POSITIVE_INFINITY);
  });
});
