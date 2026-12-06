// A number becomes text as Excel coerces it (#463, #713): 15 significant digits (14 once the exponent
// reaches 99 in size), decimal form while it has at most 20 characters without the sign, scientific form
// past that. Rerun with GENERAL_TEXT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { compactNumberText, generalNumberText } from "../../src/engine/generalNumberText.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";
import { SMALLEST_NORMAL } from "../../src/engine/decimalText.ts";

const SIGNIFICANT_DIGITS = 15;
const LARGEST_EXPONENT = 300;

describe("generalNumberText", () => {
  it("writes at most 15 significant digits", () => {
    assert.equal(generalNumberText(0.1 + 0.2), "0.3");
    assert.equal(generalNumberText(1 / 3), "0.333333333333333");
    assert.equal(generalNumberText(2 / 3), "0.666666666666667");
    assert.equal(generalNumberText(-1 / 3), "-0.333333333333333");
    assert.equal(generalNumberText(123456789012345), "123456789012345");
  });

  it("writes whole numbers and short decimals as they are", () => {
    assert.equal(generalNumberText(0), "0");
    assert.equal(generalNumberText(-0), "0");
    assert.equal(generalNumberText(42), "42");
    assert.equal(generalNumberText(-1.5), "-1.5");
    assert.equal(generalNumberText(0.000001), "0.000001");
  });

  it("writes decimal form while it has at most 20 characters, the sign not counted", () => {
    assert.equal(generalNumberText(1e15), "1000000000000000");
    assert.equal(generalNumberText(999999999999999), "999999999999999");
    assert.equal(generalNumberText(999999999999999.9), "1000000000000000");
    assert.equal(generalNumberText(2 ** 53), "9007199254740990");
    assert.equal(generalNumberText(2 ** 60), "1152921504606850000");
    assert.equal(generalNumberText(1e19), "10000000000000000000");
    assert.equal(generalNumberText(-1e19), "-10000000000000000000");
    assert.equal(generalNumberText(1e-7), "0.0000001");
    assert.equal(generalNumberText(-1.5e-7), "-0.00000015");
    assert.equal(generalNumberText(1e-18), "0.000000000000000001");
    assert.equal(generalNumberText(1.23456789012345e-4), "0.000123456789012345");
  });

  it("writes scientific form past 20 characters", () => {
    assert.equal(generalNumberText(1e20), "1E+20");
    assert.equal(generalNumberText(1e21), "1E+21");
    assert.equal(generalNumberText(-1e20), "-1E+20");
    assert.equal(generalNumberText(1e-19), "1E-19");
    assert.equal(generalNumberText(1.23456789012e-9), "1.23456789012E-09");
    assert.equal(generalNumberText(3.14159265358979e-8), "3.14159265358979E-08");
    assert.equal(generalNumberText(1e-300), "1E-300");
  });

  it("keeps 14 significant digits once the exponent reaches 99 in size", () => {
    assert.equal(generalNumberText(1.23456789012345e98), "1.23456789012345E+98");
    assert.equal(generalNumberText(1.23456789012345e99), "1.2345678901235E+99");
    assert.equal(generalNumberText(1.23456789012345e-98), "1.23456789012345E-98");
    assert.equal(generalNumberText(1.23456789012345e-99), "1.2345678901235E-99");
    assert.equal(generalNumberText(9.99999999999999e99), "1E+100");
    assert.equal(generalNumberText(Number.MAX_VALUE), "1.7976931348623E+308");
  });
});

describe("a calculated number as text in a formula", () => {
  it("joined with &", () => {
    assert.equal(formulaValue('=0.1+0.2&""'), "0.3");
    assert.equal(formulaValue('=1/3&""'), "0.333333333333333");
    assert.equal(formulaValue('=1E21&""'), "1E+21");
    assert.equal(formulaValue('=2^60&""'), "1152921504606850000");
    assert.equal(formulaValue('=1.23456789012345E+200&""'), "1.2345678901235E+200");
    assert.equal(formulaValue("=VALUETOTEXT(1E17)"), "100000000000000000");
    assert.equal(formulaValue('="a"&1&2'), "a12");
    assert.equal(valueBelow([["=1/3"]], '=A1&"!"'), "0.333333333333333!");
  });

  it("read by the text functions", () => {
    assert.equal(formulaValue("=LEN(0.1+0.2)"), 3);
    assert.equal(formulaValue('=TEXTJOIN(",",1,1/3,2/3)'), "0.333333333333333,0.666666666666667");
    assert.equal(formulaValue('=FIND("E",1E21)'), 2);
    assert.equal(formulaValue('=EXACT(0.1+0.2,"0.3")'), true);
    assert.equal(formulaValue("=CONCAT(1/3)"), "0.333333333333333");
  });

  it("leaves the number itself as it was", () => {
    assert.equal(formulaValue("=0.1+0.2"), 0.1 + 0.2);
    assert.equal(formulaValue("=(0.1+0.2)*3"), (0.1 + 0.2) * 3);
  });
});

const baseSeed = Number(process.env.GENERAL_TEXT_SEED ?? Date.now() % 1_000_000);
const GENERATED_COUNT = 5000;
const SHORT_EXPONENT_DIGITS = 14;
const SHORT_EXPONENT_FROM = 99;
const DECIMAL_WIDTH = 20;
const LARGEST_WHOLE_DIGITS = 22;
const NEAR_SAFE_INTEGER_SPREAD = 1e6;
const SCIENTIFIC = /^-?(\d)(?:\.(\d*[1-9]))?E([+-])(\d{2,})$/;

const signed = (random: () => number, magnitude: number): number => (random() < 0.5 ? -magnitude : magnitude);
const randomBits = (random: () => number): number => {
  const view = new DataView(new ArrayBuffer(8));
  view.setUint32(0, Math.floor(random() * 2 ** 32));
  view.setUint32(4, Math.floor(random() * 2 ** 32));
  return view.getFloat64(0);
};
// Every shape the rule turns on: any double, every exponent, whole numbers past 1E+15, short decimals near
// the 20-character edge, integers near 2^53.
const generators: ((random: () => number) => number)[] = [
  randomBits,
  (random) => signed(random, random() * 10 ** (Math.floor(random() * 2 * LARGEST_EXPONENT) - LARGEST_EXPONENT)),
  (random) => signed(random, Math.round(random() * 10 ** Math.floor(random() * LARGEST_WHOLE_DIGITS))),
  (random) => signed(random, Number((random() * 10).toFixed(Math.floor(random() * SIGNIFICANT_DIGITS))) * 10 ** -Math.floor(random() * LARGEST_WHOLE_DIGITS)),
  (random) => signed(random, 2 ** 53 + Math.floor((random() - 0.5) * NEAR_SAFE_INTEGER_SPREAD)),
];

/** `magnitude` (finite, above 0) as `whole / 2^halvings` with `whole` an integer, by exact doublings. */
function dyadic(magnitude: number): { whole: bigint; halvings: bigint } {
  const doubled = { value: magnitude, halvings: 0n };
  while (!Number.isInteger(doubled.value)) {
    doubled.value *= 2;
    doubled.halvings += 1n;
  }
  return { whole: BigInt(doubled.value), halvings: doubled.halvings };
}

/** Whether `number` lies exactly halfway between two 15-digit decimals: its 16-digit form ends in 5 and is exact. */
function isExactTie(number: number): boolean {
  const [mantissa = "0", exponent = "0"] = Math.abs(number).toExponential(SIGNIFICANT_DIGITS).split("e");
  if (!mantissa.endsWith("5")) return false;
  const sixteen = BigInt(mantissa.replace(".", ""));
  const power = Number(exponent) - SIGNIFICANT_DIGITS;
  const { whole, halvings } = dyadic(Math.abs(number));
  return power >= 0 ? halvings === 0n && whole === sixteen * 10n ** BigInt(power) : whole * 10n ** BigInt(-power) === sixteen * 2n ** halvings;
}

/** `number` to 15 digits, an exact tie keeping the lower ones as Excel does (#778). */
function fifteenDigitValue(number: number): number {
  if (!isExactTie(number)) return Number(number.toPrecision(SIGNIFICANT_DIGITS));
  const [mantissa = "0", exponent = "0"] = number.toExponential(SIGNIFICANT_DIGITS).split("e");
  return Number(`${mantissa.slice(0, -1)}e${exponent}`);
}

const fifteenDigitExponent = (number: number): number => Number(number.toExponential(SIGNIFICANT_DIGITS - 1).split("e")[1]);

/** The digits Excel keeps for `number`: 15, or 14 once its 15-digit exponent reaches 99 in size. */
const keptDigits = (number: number): number => (Math.abs(fifteenDigitExponent(number)) >= SHORT_EXPONENT_FROM ? SHORT_EXPONENT_DIGITS : SIGNIFICANT_DIGITS);

/** The value Excel writes: `number` to 15 digits, and those 15 rounded half up to 14 past E±99. */
function writtenValue(number: number): number {
  if (keptDigits(number) === SIGNIFICANT_DIGITS) return fifteenDigitValue(number);
  const [mantissa = "0"] = Math.abs(number)
    .toExponential(SIGNIFICANT_DIGITS - 1)
    .split("e");
  const digits = BigInt(mantissa.replace(".", ""));
  const kept = (digits + 5n) / 10n;
  return Math.sign(number) * Number(`${kept}e${fifteenDigitExponent(number) - SHORT_EXPONENT_DIGITS + 1}`);
}

/** The length of `number`'s decimal form without the sign: whole digits, point and fraction digits. */
function decimalWidth(mantissaDigits: number, exponent: number): number {
  if (exponent < 0) return 1 - exponent + mantissaDigits;
  return mantissaDigits > exponent + 1 ? mantissaDigits + 1 : exponent + 1;
}

function assertExcelText(number: number, context: string): void {
  const text = generalNumberText(number);
  const digits = keptDigits(number);
  assert.equal(Number(text), writtenValue(number), `${context} as ${text}`);
  const scientific = SCIENTIFIC.exec(text);
  if (scientific === null) {
    assert.match(text, /^-?\d+(\.\d*[1-9])?$/, `${context} as ${text}`);
    assert.ok(text.replace("-", "").length <= DECIMAL_WIDTH, `${context} as ${text}`);
    return;
  }
  const [, , fraction = "", sign, exponent = "0"] = scientific;
  const width = decimalWidth(1 + fraction.length, Number(`${sign}${exponent}`));
  assert.ok(width > DECIMAL_WIDTH && fraction.length < digits, `${context} as ${text}`);
}

describe(`the text read back is the number to the digits Excel keeps, in the form its width allows (seed ${baseSeed})`, () => {
  it("for generated numbers across the whole double range", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_COUNT }).forEach((_, index) => {
      const number = (generators[index % generators.length] ?? randomBits)(random);
      if (!Number.isFinite(number) || Math.abs(number) < SMALLEST_NORMAL) return;
      assertExcelText(number, `seed ${baseSeed}: ${number}`);
    });
  });
});

const LARGEST_COMPACT_EXPONENT = 14;
const SMALLEST_COMPACT_EXPONENT = -6;

describe(`complex numbers' compact form keeps 15 digits, decimal from 1E-06 to below 1E+15 (seed ${baseSeed})`, () => {
  it("for chosen numbers", () => {
    assert.equal(compactNumberText(1e15), "1E+15");
    assert.equal(compactNumberText(999999999999999), "999999999999999");
    assert.equal(compactNumberText(1e-7), "1E-07");
    assert.equal(compactNumberText(0.000001), "0.000001");
    assert.equal(compactNumberText(-1.5e-7), "-1.5E-07");
    assert.equal(compactNumberText(9.71297746009434e307), "9.71297746009434E+307");
  });

  it("for generated numbers across the whole double range", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_COUNT }).forEach((_, index) => {
      const number = (generators[index % generators.length] ?? randomBits)(random);
      if (!Number.isFinite(number) || Math.abs(number) < SMALLEST_NORMAL) return;
      const text = compactNumberText(number);
      const context = `seed ${baseSeed}: ${number} as ${text}`;
      assert.equal(Number(text), fifteenDigitValue(number), context);
      const exponent = fifteenDigitExponent(number);
      const scientific = exponent > LARGEST_COMPACT_EXPONENT || exponent < SMALLEST_COMPACT_EXPONENT;
      assert.equal(SCIENTIFIC.test(text), scientific, context);
    });
  });
});
