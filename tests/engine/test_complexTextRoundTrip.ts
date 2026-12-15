// Complex text read back (#174): what writeComplex writes, parseComplex reads as each part at its 15 digits
// (atFifteenDigits), over pairs with zero, subnormal and largest parts and parts either side of the two limits. Both
// limits apply to the part at 15 digits, as Excel's: one below the smallest normal number is written as 0 with its
// sign or as digits that read back as 0 (`1-0i` is Excel's recorded answer), and a pair with one from 1E+308 up is
// not read back, since VALUE reads no exponent past 307. Rerun with COMPLEX_ROUND_TRIP_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { writeComplex } from "../../src/engine/functions/complex-math.ts";
import { parseComplex } from "../../src/engine/functions/complexText.ts";
import { atFifteenDigits } from "../../src/engine/fifteenDigits.ts";
import { valueOfText } from "../../src/engine/numericCoercion.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["COMPLEX_ROUND_TRIP_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 5000;
// The binary exponents of the normal doubles, so an arbitrary part may be any of them.
const SMALLEST_NORMAL_EXPONENT = -1022;
const LARGEST_EXPONENT = 1023;
const SMALLEST_NORMAL = 2 ** SMALLEST_NORMAL_EXPONENT;
// The smallest number whose text VALUE refuses: an exponent of 308.
const UNREAD_FROM = 1e308;
// How far either side of a limit the boundary parts are drawn, relative to it: a few units in the 15th digit.
const BOUNDARY_SPREAD = 1e-13;
const READING = { preferDDMMYYYY: false, currentYear: 2026 };
const reader = (text: string): number | null => valueOfText(text, READING);

const around = (limit: number, random: Random): number => limit * (1 + (random() * 2 - 1) * BOUNDARY_SPREAD);

/** A part drawn across the range: 0 of either sign, subnormal, either side of a limit, the largest, or anywhere. */
function anyPart(random: Random): number {
  const sign = random() < 0.5 ? -1 : 1;
  const kind = pick(random, ["zero", "subnormal", "smallestNormal", "top", "largest", "any"]);
  if (kind === "zero") return sign * 0;
  if (kind === "subnormal") return sign * random() * SMALLEST_NORMAL;
  if (kind === "smallestNormal") return sign * around(SMALLEST_NORMAL, random);
  if (kind === "top") return sign * around(UNREAD_FROM, random);
  if (kind === "largest") return sign * Number.MAX_VALUE;
  return sign * (1 + random()) * 2 ** (SMALLEST_NORMAL_EXPONENT + Math.floor(random() * (LARGEST_EXPONENT - SMALLEST_NORMAL_EXPONENT + 1)));
}

/** What `part`'s text reads back as: the part at 15 digits, 0 below the smallest normal number, null from 1E+308 up. */
function expectedRead(part: number): number | null {
  const kept = atFifteenDigits(part);
  if (Math.abs(kept) >= UNREAD_FROM) return null;
  return Math.abs(kept) < SMALLEST_NORMAL ? 0 : kept;
}

const readBack = (text: string): readonly [number, number] | null => {
  const read = parseComplex(text, reader);
  return read === null ? null : [read.value.re, read.value.im];
};

/** The pair `text` should read back as, a zero part's sign aside (the text keeps it, the value does not need to). */
function expectedPair(value: { re: number; im: number }): readonly [number, number] | null {
  const re = expectedRead(value.re);
  const im = expectedRead(value.im);
  return re === null || im === null ? null : [re, im];
}

const unsignedZero = (pair: readonly [number, number] | null): readonly [number, number] | null => (pair === null ? null : [pair[0] + 0, pair[1] + 0]);

describe(`complex text read back (seed ${SEED})`, () => {
  it("reads every written pair back as its parts at 15 digits, 0 below the smallest normal number, none from 1E+308 up", () => {
    const random = seededRandom(SEED);
    Array.from({ length: TRIALS }).forEach(() => {
      const value = { re: anyPart(random), im: anyPart(random) };
      const text = writeComplex(value, "i");
      assert.deepEqual(unsignedZero(readBack(text)), expectedPair(value), `${text} (seed ${SEED})`);
    });
  });

  it("writes a part below the smallest normal number as 0 with its sign, as Excel does, which reads back as 0", () => {
    assert.equal(writeComplex({ re: 1, im: -(2 ** -1040) }, "i"), "1-0i");
    assert.deepEqual(readBack("1-0i"), [1, -0]);
    assert.equal(writeComplex({ re: -(2 ** -1040), im: -1 }, "j"), "-0-j");
  });

  it("reads the smallest normal number back as 0, its 15 digits lying below it", () => {
    assert.equal(writeComplex({ re: SMALLEST_NORMAL, im: 1 }, "i"), "2.2250738585072E-308+i");
    assert.deepEqual(readBack("2.2250738585072E-308+i"), [0, 1]);
  });

  it("reads no part whose 15 digits reach 1E+308, as VALUE reads no exponent past 307", () => {
    assert.equal(writeComplex({ re: 1, im: Number.MAX_VALUE }, "i"), "1+1.79769313486232E+308i");
    assert.equal(readBack("1+1.79769313486232E+308i"), null);
    assert.equal(writeComplex({ re: 9.999999999999998e307, im: 1 }, "i"), "1E+308+i");
    assert.equal(readBack("1E+308+i"), null);
    assert.deepEqual(readBack("1+9.99999999999999E+307i"), [1, 9.99999999999999e307]);
  });
});
