// The finest binary place of a double (src/engine/functions/doubleBits.ts): fixed values across normals and
// subnormals, and the generated check that the double over 2 to that power is an odd whole number. Rerun with
// DOUBLE_BITS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { finestBinaryPlace } from "../../src/engine/functions/doubleBits.ts";
import { seededRandom } from "./seededRandom.ts";

const DRAWS = 2000;
const LARGEST_EXPONENT = 1023;
const SMALLEST_EXPONENT = -1074;

const FIXED: [number, number][] = [
  [1, 0],
  [-1, 0],
  [3, 0],
  [6, 1],
  [0.5, -1],
  [0.75, -2],
  [0.1, -55],
  [2 ** LARGEST_EXPONENT, LARGEST_EXPONENT],
  [Number.MAX_VALUE, LARGEST_EXPONENT - 52],
  [2 ** -1022, -1022],
  [Number.MIN_VALUE, SMALLEST_EXPONENT],
  [-3 * Number.MIN_VALUE, SMALLEST_EXPONENT],
  [2 ** -1030, -1030],
  [2 ** 53 + 2, 1],
];

/** A double with a random sign, binary exponent and significand, normal or subnormal. */
function drawnDouble(random: () => number): number {
  const exponent = Math.floor(random() * (LARGEST_EXPONENT - SMALLEST_EXPONENT)) + SMALLEST_EXPONENT;
  const significand = 1 + Math.floor(random() * 2 ** 52) * 2 ** -52;
  const magnitude = significand * 2 ** Math.min(exponent, LARGEST_EXPONENT - 1);
  return magnitude === 0 ? Number.MIN_VALUE : random() < 0.5 ? -magnitude : magnitude;
}

describe("finestBinaryPlace", () => {
  it("answers the exponent of the lowest set bit for fixed doubles", () => {
    FIXED.forEach(([value, place]) => assert.equal(finestBinaryPlace(value), place, `finestBinaryPlace(${value})`));
  });

  it("leaves an odd whole number when the double is divided by 2 to that power", () => {
    const seed = Number(process.env["DOUBLE_BITS_SEED"] ?? Date.now());
    const random = seededRandom(seed);
    Array.from({ length: DRAWS }, () => drawnDouble(random)).forEach((value) => {
      const place = finestBinaryPlace(value);
      const quotient = Math.abs(value) / 2 ** place;
      assert.ok(place >= SMALLEST_EXPONENT && place <= LARGEST_EXPONENT, `place of ${value} (seed ${seed})`);
      assert.ok(Number.isInteger(quotient) && quotient % 2 === 1, `${value} / 2^${place} = ${quotient} (seed ${seed})`);
    });
  });
});
