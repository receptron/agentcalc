// The 15 significant digits Excel keeps: rounded to nearest, a double lying exactly halfway keeping the
// lower digits (#778), through ROUND, FIXED, TEXT and `&`; and TEXT's scientific form of all-nines
// values. Rerun the generated checks with FIFTEEN_DIGITS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { atFifteenDigits, fifteenDigitsOf } from "../../src/engine/fifteenDigits.ts";
import { generalNumberText } from "../../src/engine/generalNumberText.ts";
import { roundDownTo, roundTo, roundUpTo } from "../../src/engine/math-ops.ts";
import { fixedText } from "../../src/engine/numberText.ts";
import { formatWithPattern } from "../../src/engine/textFormat.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { seededRandom, type Random } from "./seededRandom.ts";

const SCIENTIFIC_15 = "0.00000000000000E+00";
const TIE_LOW = 1e15;
const TIE_HIGH = 1e16;
const LARGEST_SAFE = 2 ** 53;
const LARGEST_FIVE_POWER = 22;
const GENERATED = 3000;

const nextUp = (value: number): number => {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  view.setBigUint64(0, view.getBigUint64(0) + 1n);
  return view.getFloat64(0);
};

describe("15-digit ties, against Excel's recorded answers", () => {
  recordedCases("fifteen-digit-ties-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

describe("fifteenDigitsOf", () => {
  it("keeps the lower digits of an exact tie, at either parity", () => {
    assert.deepEqual(fifteenDigitsOf(100000000000000.5), { digits: "100000000000000", exponent: 14 });
    assert.deepEqual(fifteenDigitsOf(100000000000001.5), { digits: "100000000000001", exponent: 14 });
    assert.deepEqual(fifteenDigitsOf(999999999999999.5), { digits: "999999999999999", exponent: 14 });
    assert.deepEqual(fifteenDigitsOf(1000000000000005), { digits: "100000000000000", exponent: 15 });
  });

  it("rounds a value just off a tie to nearest", () => {
    assert.deepEqual(fifteenDigitsOf(100000000000001.625), { digits: "100000000000002", exponent: 14 });
    assert.deepEqual(fifteenDigitsOf(nextUp(100000000000001.5)), { digits: "100000000000002", exponent: 14 });
    // The double nearest 1.000000000000015 lies above the tie.
    assert.deepEqual(fifteenDigitsOf(1.000000000000015), { digits: "100000000000002", exponent: 0 });
    // 0.0007514859437942505 is 0.000751485943794250521…: above the tie, though its 16-digit form ends in 5.
    assert.deepEqual(fifteenDigitsOf(0.0007514859437942505), { digits: "751485943794251", exponent: -4 });
    assert.deepEqual(fifteenDigitsOf(2 / 3), { digits: "666666666666667", exponent: -1 });
  });

  it("handles the ends of the range", () => {
    assert.deepEqual(fifteenDigitsOf(Number.MAX_VALUE), { digits: "179769313486232", exponent: 308 });
    assert.deepEqual(fifteenDigitsOf(Number.MIN_VALUE), { digits: "494065645841247", exponent: -324 });
    assert.deepEqual(fifteenDigitsOf(2.2250738585072014e-308), { digits: "222507385850720", exponent: -308 });
  });
});

describe("atFifteenDigits", () => {
  it("reads a value back at its 15 digits, with its sign", () => {
    assert.equal(atFifteenDigits(100000000000001.5), 100000000000001);
    assert.equal(atFifteenDigits(-100000000000001.5), -100000000000001);
    assert.equal(atFifteenDigits(0.1 + 0.2), 0.3);
  });

  it("returns a value whose 15 digits pass the largest double as it is", () => {
    assert.equal(atFifteenDigits(Number.MAX_VALUE), Number.MAX_VALUE);
    assert.equal(atFifteenDigits(-Number.MAX_VALUE), -Number.MAX_VALUE);
  });

  it("returns 0 for either zero and a value that is not finite as it is", () => {
    assert.ok(Object.is(atFifteenDigits(-0), 0));
    assert.equal(atFifteenDigits(Infinity), Infinity);
    assert.equal(atFifteenDigits(-Infinity), -Infinity);
    assert.ok(Number.isNaN(atFifteenDigits(Number.NaN)));
  });
});

describe("the rounding functions on a tie", () => {
  it("ROUND, ROUNDUP and ROUNDDOWN read the tie at its lower 15 digits", () => {
    assert.equal(roundTo(100000000000001.5, 0), 100000000000001);
    assert.equal(roundUpTo(100000000000001.5, 0), 100000000000001);
    assert.equal(roundDownTo(100000000000001.5, 0), 100000000000001);
    assert.equal(roundTo(-100000000000001.5, 0), -100000000000001);
  });

  it("round the value's own digits, not a binary product's", () => {
    assert.equal(roundTo(1.005, 2), 1.01);
    assert.equal(roundTo(2.675, 2), 2.68);
    assert.equal(fixedText(718165493011.4745, 3, true), "718165493011.474");
    assert.equal(fixedText(0.0007514859437942505, 18, true), "0.000751485943794251");
  });

  it("move the rounded units back in decimal, not by dividing by a binary power of ten", () => {
    assert.equal(roundTo(999999999999999.5, -5), 1e15);
    assert.equal(roundUpTo(999999999999999.5, -5), 1e15);
    assert.equal(roundDownTo(999999999999999.5, -5), 999999999900000);
    assert.ok(Object.is(roundTo(-0.4, 0), -0));
  });
});

describe("TEXT's scientific form of all-nines values", () => {
  it("keeps the exponent of the first digit", () => {
    assert.equal(formatWithPattern(999999999999999, SCIENTIFIC_15), "9.99999999999999E+14");
    assert.equal(formatWithPattern(9.99999999999999e-123, SCIENTIFIC_15), "9.99999999999999E-123");
    assert.equal(formatWithPattern(9.99999999999999e307, "0.00000000000000000E+00"), "9.99999999999999000E+307");
  });

  it("writes the largest double", () => {
    assert.equal(formatWithPattern(Number.MAX_VALUE, "0.00E+00"), "1.80E+308");
    assert.equal(formatWithPattern(Number.MAX_VALUE, "##0.0E+0"), "179.8E+306");
  });

  it("still carries to the next power when fewer digits are shown", () => {
    assert.equal(formatWithPattern(999999999999999, "0.00E+00"), "1.00E+15");
    assert.equal(formatWithPattern(9999.5, "0.0E+0"), "1.0E+4");
  });
});

interface Tie {
  value: number;
  /** The 15 digits below the tie. */
  lower: string;
  exponent: number;
}

/** An exact tie q / 2^m whose decimal expansion q·5^m has 16 digits ending in 5, or null when q·5^m
 *  is not a safe integer. */
function generatedTie(random: Random): Tie | null {
  const power = Math.floor(random() * (LARGEST_FIVE_POWER + 1));
  const five = 5 ** power;
  const low = Math.ceil(TIE_LOW / five);
  const drawn = low + Math.floor(random() * (Math.floor(TIE_HIGH / five) - low));
  const odd = power === 0 ? drawn - (drawn % 10) + 5 : drawn + 1 - (drawn % 2);
  const expansion = odd * five;
  if (expansion >= TIE_HIGH || expansion > LARGEST_SAFE) return null;
  return { value: odd / 2 ** power, lower: String(expansion).slice(0, -1), exponent: String(expansion).length - 1 - power };
}

const generatedTies = (random: Random): Tie[] => Array.from({ length: GENERATED }, () => generatedTie(random)).filter((tie): tie is Tie => tie !== null);

const raised = (digits: string): string => String(BigInt(digits) + 1n);

const scientific = (digits: string, exponent: number): string =>
  `${digits[0]}.${digits.slice(1)}E${exponent < 0 ? "-" : "+"}${String(Math.abs(exponent)).padStart(2, "0")}`;

const baseSeed = Number(process.env["FIFTEEN_DIGITS_SEED"] ?? Date.now() % 1_000_000);

describe(`generated ties keep their lower digits, the double above them rounds up (seed ${baseSeed})`, () => {
  const ties = generatedTies(seededRandom(baseSeed));

  it("fifteenDigitsOf", () => {
    ties.forEach(({ value, lower, exponent }) => {
      assert.deepEqual(fifteenDigitsOf(value), { digits: lower, exponent }, `seed ${baseSeed}: ${value}`);
      const above = raised(lower);
      if (above.length === lower.length) assert.equal(fifteenDigitsOf(nextUp(value)).digits, above, `seed ${baseSeed}: above ${value}`);
    });
  });

  it("TEXT scientific and `&` write the lower digits", () => {
    ties.forEach(({ value, lower, exponent }) => {
      assert.equal(formatWithPattern(value, SCIENTIFIC_15), scientific(lower, exponent), `seed ${baseSeed}: ${value}`);
      assert.equal(Number(generalNumberText(value)), Number(`${lower}e${exponent - lower.length + 1}`), `seed ${baseSeed}: ${value}`);
    });
  });

  it("ROUND at the tie's position keeps the lower digits", () => {
    ties.forEach(({ value, lower, exponent }) => {
      const decimals = lower.length - 1 - exponent;
      assert.equal(roundTo(value, decimals), Number(`${lower}e${-decimals}`), `seed ${baseSeed}: ${value}`);
    });
  });
});
