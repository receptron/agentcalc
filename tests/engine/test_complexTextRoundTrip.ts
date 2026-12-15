// Complex text read back (#174): what writeComplex writes, parseComplex reads as each part to its 15 digits, over
// pairs with zero, subnormal, smallest-normal and near-largest parts. A subnormal part is written as 0 with its sign
// (`1-0i`, Excel's recorded answer) and reads back as 0, which is what Excel holds for it; a part from 1E+308 up is
// written but is not read back, since VALUE reads no exponent past 307. Rerun with COMPLEX_ROUND_TRIP_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { writeComplex } from "../../src/engine/functions/complex-math.ts";
import { parseComplex } from "../../src/engine/functions/complexText.ts";
import { valueOfText } from "../../src/engine/numericCoercion.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["COMPLEX_ROUND_TRIP_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 3000;
const SMALLEST_NORMAL = 2 ** -1022;
// The largest number VALUE reads, as Excel's: 15 nines at exponent 307.
const LARGEST_READ = 9.99999999999999e307;
// Half a unit in the 15th significant digit, relative to the part: the most a 15-digit text can move it.
const FIFTEEN_DIGIT_REACH = 5e-15;
const READING = { preferDDMMYYYY: false, currentYear: 2026 };
const reader = (text: string): number | null => valueOfText(text, READING);

/** A part drawn across the range VALUE reads: 0 of either sign, subnormal, smallest normal, near the top, or anywhere. */
function anyPart(random: Random): number {
  const sign = random() < 0.5 ? -1 : 1;
  const kind = pick(random, ["zero", "subnormal", "smallestNormal", "top", "any"]);
  if (kind === "zero") return sign * 0;
  if (kind === "subnormal") return sign * random() * SMALLEST_NORMAL;
  if (kind === "smallestNormal") return sign * SMALLEST_NORMAL * (1 + random());
  if (kind === "top") return sign * LARGEST_READ * (1 - random() * 1e-3);
  return sign * (1 + random()) * 2 ** Math.floor((random() * 2 - 1) * 1020);
}

/** Whether `read` is what `part`'s text reads back as: 0 for a part Excel holds as 0, else the part to 15 digits. */
function readsAs(part: number, read: number): boolean {
  if (Math.abs(part) < SMALLEST_NORMAL) return read === 0;
  return Math.sign(read) === Math.sign(part) && Math.abs(read - part) <= FIFTEEN_DIGIT_REACH * Math.abs(part);
}

const readBack = (text: string): readonly [number, number] | null => {
  const read = parseComplex(text, reader);
  return read === null ? null : [read.value.re, read.value.im];
};

describe(`complex text read back (seed ${SEED})`, () => {
  it("reads every written pair in VALUE's range back to its parts at 15 digits, a subnormal part as 0", () => {
    const random = seededRandom(SEED);
    Array.from({ length: TRIALS }).forEach(() => {
      const value = { re: anyPart(random), im: anyPart(random) };
      const text = writeComplex(value, "i");
      const read = readBack(text);
      assert.ok(read !== null, `${text} (seed ${SEED})`);
      assert.ok(readsAs(value.re, read[0]) && readsAs(value.im, read[1]), `${text} (seed ${SEED})`);
    });
  });

  it("writes a subnormal part as 0 with its sign, as Excel does, which reads back as 0", () => {
    assert.equal(writeComplex({ re: 1, im: -(2 ** -1040) }, "i"), "1-0i");
    assert.deepEqual(readBack("1-0i"), [1, -0]);
    assert.equal(writeComplex({ re: -(2 ** -1040), im: -1 }, "j"), "-0-j");
  });

  it("writes a part from 1E+308 up, which is not read back, as VALUE reads no exponent past 307", () => {
    assert.equal(writeComplex({ re: 1, im: Number.MAX_VALUE }, "i"), "1+1.79769313486232E+308i");
    assert.equal(readBack("1+1.79769313486232E+308i"), null);
    assert.equal(readBack("1+1E+308i"), null);
    assert.deepEqual(readBack("1+9.99999999999999E+307i"), [1, LARGEST_READ]);
  });
});
