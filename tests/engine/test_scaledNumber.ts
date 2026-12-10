// scaledNumber (#468): a mantissa × 2^exponent is exact while the answer is in range, rounded once when
// it is subnormal, and an exponent past the number range is answered at once (it never steps through a
// huge exponent). Generated cases are held to an exact oracle and print their seed; rerun one with
// SCALED_NUMBER_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { normalised, plainValue, scaledExpOfNegative, timesPowerOfTwo } from "../../src/engine/functions/scaledNumber.ts";
import { exactlyTimesPowerOfTwo } from "./exactDyadic.ts";
import { seededRandom, type Random } from "./seededRandom.ts";

const GENERATED_CASES = 20_000;
const SMALLEST_POWER = -1074;
const LARGEST_POWER = 1023;
// Exponents reach a little past the number range on both sides, and past one 2^1000 step.
const EXPONENT_REACH = 2150;
// How far around the subnormal numbers an aimed exponent lands.
const AIM_SPREAD = 60;
const SUBNORMAL_MIDDLE = -1050;

describe("scaled numbers", () => {
  it("multiply by a power of two exactly, across the whole range", () => {
    assert.equal(timesPowerOfTwo(3, 10), 3072);
    assert.equal(timesPowerOfTwo(2 ** 1000, -2000), 2 ** -1000);
    assert.equal(timesPowerOfTwo(2 ** -1000, 2000), 2 ** 1000);
    assert.equal(timesPowerOfTwo(1, -1074), Number.MIN_VALUE);
  });

  it("round once when the answer is subnormal, where stepping by 2^-1000 first would round twice", () => {
    // One generated MDETERM case's expected side: -2.318649548278482e-7 · 2^-1002 is -1094951291231114.625 · 2^-1074.
    assert.equal(timesPowerOfTwo(-2.318649548278482e-7, -1002), -1094951291231115 * Number.MIN_VALUE);
    assert.equal(timesPowerOfTwo(3, -1075), Number.MIN_VALUE * 2);
    assert.equal(timesPowerOfTwo(1, -1075), 0);
    assert.ok(Object.is(timesPowerOfTwo(-1, -1075), -0));
    assert.equal(timesPowerOfTwo(Number.MIN_VALUE, 2097), 2 ** 1023);
  });

  it("answer Infinity or 0 at once for an exponent past the range, finite or not", () => {
    assert.equal(timesPowerOfTwo(1, 1e15), Number.POSITIVE_INFINITY);
    assert.equal(timesPowerOfTwo(-1, 1e15), Number.NEGATIVE_INFINITY);
    assert.equal(timesPowerOfTwo(1, -1e15), 0);
    assert.equal(timesPowerOfTwo(5, Number.POSITIVE_INFINITY), Number.POSITIVE_INFINITY);
    assert.equal(timesPowerOfTwo(5, Number.NEGATIVE_INFINITY), 0);
    assert.equal(timesPowerOfTwo(0, 1e15), 0);
  });

  it("keep a normalised mantissa near 1 and give the same value back", () => {
    const scaled = normalised({ mantissa: 2 ** 900, exponent: 7 });
    assert.ok(Math.abs(Math.log2(scaled.mantissa)) <= 500);
    assert.equal(plainValue(scaled), 2 ** 907);
  });

  it("give e^(−x) beyond the number range as a scaled number", () => {
    assert.equal(plainValue(scaledExpOfNegative(1)), Math.exp(-1));
    const tiny = scaledExpOfNegative(800);
    assert.ok(Math.abs(Math.log2(tiny.mantissa) + tiny.exponent + 800 / Math.LN2) < 1e-9);
  });
});

const randomValue = (random: Random, low: number, high: number): number =>
  (random() < 0.5 ? -1 : 1) * (1 + random()) * 2 ** Math.floor(low + random() * (high - low));

/** A third anywhere, a third aimed into or near the subnormal numbers, and a third aimed there from
 *  values near 1 by more than one 2^-1000 step, the path that once rounded twice. */
function randomCase(random: Random): [number, number] {
  const kind = random();
  if (kind < 1 / 3) return [randomValue(random, SMALLEST_POWER, LARGEST_POWER), Math.floor((random() * 2 - 1) * EXPONENT_REACH)];
  const value = kind < 2 / 3 ? randomValue(random, SMALLEST_POWER, LARGEST_POWER) : randomValue(random, -AIM_SPREAD, 0);
  return [value, Math.round(SUBNORMAL_MIDDLE - Math.log2(Math.abs(value)) + (random() - 0.5) * AIM_SPREAD)];
}

const baseSeed = Number(process.env["SCALED_NUMBER_SEED"] ?? Date.now() % 1_000_000);

describe(`timesPowerOfTwo against an exact oracle (seed ${baseSeed})`, () => {
  it("is value · 2^exponent rounded once, subnormal answers, 0 and Infinity included", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const [value, exponent] = randomCase(random);
      const label = `seed ${baseSeed}: timesPowerOfTwo(${value}, ${exponent})`;
      assert.ok(Object.is(timesPowerOfTwo(value, exponent), exactlyTimesPowerOfTwo(value, exponent)), label);
    });
  });
});
