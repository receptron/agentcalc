// TEXT(x,"General") writes the General display form: decimal in at most 11 characters while that
// is as near as 6-digit scientific form, scientific otherwise (#577). Excel's answers are the
// recorded ones in IronCalc's test workbook (github.com/ironcalc/IronCalc,
// xlsx/tests/calc_tests/TEXT/TEXT.xlsx, sheet NUMBERS, column H), and Mac Excel 365 en-US's in
// formulon's oracle (value_date_text_locale: general_exponent_98/99/minus_99). Rerun with
// GENERAL_DISPLAY_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { generalDisplayText } from "../../src/engine/generalDisplayText.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const RECORDED: readonly [number, string][] = [
  [12, "12"],
  [1 / 3, "0.333333333"],
  [12345.6789, "12345.6789"],
  [-12, "-12"],
  [-1 / 3, "-0.333333333"],
  [0, "0"],
  [123456789012, "1.23457E+11"],
  [1.2e-16, "1.2E-16"],
  [1.23456e19, "1.23456E+19"],
  [25000000000, "25000000000"],
  [250000000000, "2.5E+11"],
  [1e16, "1E+16"],
  [-2.7e-18, "-2.7E-18"],
  [-2.5e-10, "-2.5E-10"],
  [-2.5e-9, "-2.5E-09"],
  [-1e-8, "-0.00000001"],
  [-1000000000, "-1000000000"],
];

// From an exponent of 99 in size, scientific form keeps five digits.
const RECORDED_PAST_E99: readonly [string, string][] = [
  ['=TEXT(1.23456789012345E+99,"General")', "1.2346E+99"],
  ['=TEXT(-1.23456789012345E-99,"General")', "-1.2346E-99"],
  ['=TEXT(1.23456789012345E+98,"General")', "1.23457E+98"],
];

describe("generalDisplayText", () => {
  it("answers as Excel recorded", () => RECORDED.forEach(([number, text]) => assert.equal(generalDisplayText(number), text, String(number))));

  it("keeps decimal form while it is as near as scientific form", () => {
    assert.equal(generalDisplayText(0.0001234567), "0.000123457");
    assert.equal(generalDisplayText(0.00001234567), "1.23457E-05");
    assert.equal(generalDisplayText(0.000000001), "0.000000001");
    assert.equal(generalDisplayText(0.0000000001), "1E-10");
  });

  it("below 1E-04, keeps decimal form only when it is exact (Mac en-US, Mac ja-JP, Win ja-JP)", () => {
    assert.equal(generalDisplayText(1.0000001e-5), "1E-05");
    assert.equal(generalDisplayText(9.999999e-5), "1E-04");
    assert.equal(generalDisplayText(1.2345e-5), "0.000012345");
    assert.equal(generalDisplayText(1e-5), "0.00001");
    assert.equal(generalDisplayText(0.0001000001), "0.0001");
    assert.equal(formulaValue('=TEXT(VALUE("1.0000001e-05"),"@")'), "1E-05");
  });

  it("writes a value that is not finite as JavaScript does, and -0 as 0", () => {
    assert.equal(generalDisplayText(Number.NaN), "NaN");
    assert.equal(generalDisplayText(Number.POSITIVE_INFINITY), "Infinity");
    assert.equal(generalDisplayText(-0), "0");
  });
});

describe("TEXT's General section", () => {
  it("answers as Excel recorded past E±99", () => RECORDED_PAST_E99.forEach(([formula, text]) => assert.equal(formulaValue(formula), text, formula)));

  it("writes the display form, while & keeps 15 digits", () => {
    assert.equal(formulaValue('=TEXT(1/3,"General")'), "0.333333333");
    assert.equal(formulaValue('=TEXT(-1/3,"General;(General)")'), "(0.333333333)");
    assert.equal(formulaValue('=TEXT(123456789012,"[Red]General")'), "1.23457E+11");
    assert.equal(formulaValue('=TEXT(0.1+0.2,"General")'), "0.3");
    assert.equal(formulaValue('=TEXT(1E-7,"General")'), "0.0000001");
    assert.equal(formulaValue('=1/3&""'), "0.333333333333333");
  });
});

const DISPLAY_WIDTH = 11;
const SCIENTIFIC_DIGITS = 6;
const SHORT_EXPONENT_FROM = 99;
const LARGEST_EXPONENT = 308;
const SAMPLES = 3000;
const NEAR_THRESHOLD = [98, 99, 100] as const;
// Half a unit in the last kept digit, with room for the rounding of the comparison itself.
const ROUNDING_ROOM = 1 + 1e-9;
const baseSeed = Number(process.env["GENERAL_DISPLAY_SEED"] ?? Date.now() % 1_000_000);

const decimalExponent = (number: number): number => Number(number.toExponential(SCIENTIFIC_DIGITS * 2).split("e")[1]);
/** The significant digits General may keep for `number`: one fewer from an exponent of 99 in size. */
const keptDigits = (number: number): number => (Math.abs(decimalExponent(number)) >= SHORT_EXPONENT_FROM ? SCIENTIFIC_DIGITS - 1 : SCIENTIFIC_DIGITS);
const halfUnitOfLastDigit = (number: number): number => 0.5 * 10 ** (decimalExponent(number) - (keptDigits(number) - 1)) * ROUNDING_ROOM;

/** A positive normal number: a random mantissa at any exponent, or one at an exponent beside E±99. */
function generatedNumber(random: () => number): number {
  const nearThreshold = random() < 0.5;
  const size = nearThreshold ? (NEAR_THRESHOLD[Math.floor(random() * NEAR_THRESHOLD.length)] ?? SHORT_EXPONENT_FROM) : Math.floor(random() * LARGEST_EXPONENT);
  const exponent = random() < 0.5 ? -size : size;
  return (1 + random() * 9) * 10 ** exponent;
}

describe(`generated numbers (seed ${baseSeed})`, () => {
  it("fit the width in decimal form, keep 6 digits in scientific form (5 from E±99), lie within half a unit of the last kept digit, and mirror their sign", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: SAMPLES }).forEach(() => {
      const number = generatedNumber(random);
      const text = generalDisplayText(number);
      const context = `seed ${baseSeed}: ${number} as ${text}`;
      const [mantissa = "", writtenExponent] = text.split("E");
      if (writtenExponent === undefined) assert.ok(text.length <= DISPLAY_WIDTH, context);
      else assert.ok(mantissa.replace(".", "").length <= keptDigits(number), context);
      assert.ok(Math.abs(Number(text) - number) <= halfUnitOfLastDigit(number), context);
      assert.equal(generalDisplayText(-number), `-${text}`, context);
    });
  });
});
