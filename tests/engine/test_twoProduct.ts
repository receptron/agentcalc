// twoProduct and productError, the one error-free product the engine shares, against the exact dyadic oracle
// (exactDyadic.ts). Generated cases print their seed; rerun one with TWO_PRODUCT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { dyadicOf, exactProduct, roundedToDouble, type Dyadic } from "./exactDyadic.ts";
import { anyDouble, forTrials, type Random } from "./seededRandom.ts";
import { productError, twoProduct } from "../../src/engine/functions/double-double-math.ts";

const SEED = Number(process.env["TWO_PRODUCT_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 2000;
// Inside double-double-math's stated domain: each factor and the product within 2^±500, where the split is exact.
const FACTOR_SPREAD = 250;
// Anywhere in the range, overflow and subnormals included, for the property that needs no exactness.
const FULL_SPREAD = 1074;

const sameValue = (left: Dyadic, right: Dyadic): boolean => {
  const power = Math.min(left.power, right.power);
  return left.integer << BigInt(left.power - power) === right.integer << BigInt(right.power - power);
};

const addedExactly = (parts: readonly number[]): Dyadic => {
  const dyadics = parts.map(dyadicOf);
  const power = Math.min(...dyadics.map((part) => part.power));
  return { integer: dyadics.reduce((total, part) => total + (part.integer << BigInt(part.power - power)), 0n), power };
};

/** A pair drawn inside the domain: plain, one ulp off a power of two, or with many bits set. */
function domainPair(random: Random): [number, number] {
  const p = anyDouble(random, FACTOR_SPREAD);
  const choice = random();
  if (choice < 0.25) return [p, (1 - 2 ** -53) * 2 ** Math.floor((random() * 2 - 1) * FACTOR_SPREAD)];
  if (choice < 0.5) return [p, p];
  return [p, anyDouble(random, FACTOR_SPREAD)];
}

describe(`twoProduct and productError (seed ${SEED})`, () => {
  it("answers the rounded product and its exact rounding error, so the two add back to p·q exactly", () =>
    forTrials(SEED, TRIALS, (random) => {
      const [p, q] = domainPair(random);
      const [product, error] = twoProduct(p, q);
      const exact = exactProduct(p, q);
      assert.equal(product, roundedToDouble(exact), `${p} · ${q}, seed ${SEED}`);
      assert.ok(sameValue(addedExactly([product, error]), exact), `${p} · ${q}, seed ${SEED}`);
    }));

  it("gives productError the same error as twoProduct anywhere in the range, overflow and subnormals included", () =>
    forTrials(SEED, TRIALS, (random) => {
      const [p, q] = [anyDouble(random, FULL_SPREAD), anyDouble(random, FULL_SPREAD)];
      const [product, error] = twoProduct(p, q);
      assert.ok(Object.is(productError(p, q, product), error), `${p} · ${q}, seed ${SEED}`);
    }));

  it("leaves no error where the product is exact, and the part rounding dropped where it is not", () => {
    assert.deepEqual(twoProduct(3, 2 ** -10), [3 * 2 ** -10, 0]);
    assert.deepEqual(twoProduct(0, 5), [0, 0]);
    assert.equal(productError(1 + 2 ** -27, 1 + 2 ** -27, (1 + 2 ** -27) ** 2), 2 ** -54);
  });
});
