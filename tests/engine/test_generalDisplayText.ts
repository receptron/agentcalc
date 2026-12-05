// TEXT(x,"General") writes the General display form: decimal in at most 11 characters while that
// is as near as 6-digit scientific form, scientific otherwise (#577). Excel's answers are the
// recorded ones in IronCalc's test workbook (github.com/ironcalc/IronCalc,
// xlsx/tests/calc_tests/TEXT/TEXT.xlsx, sheet NUMBERS, column H). Rerun with GENERAL_DISPLAY_SEED=<seed>.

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

describe("generalDisplayText", () => {
  it("answers as Excel recorded", () => RECORDED.forEach(([number, text]) => assert.equal(generalDisplayText(number), text, String(number))));

  it("keeps decimal form while it is as near as scientific form", () => {
    assert.equal(generalDisplayText(0.0001234567), "0.000123457");
    assert.equal(generalDisplayText(0.00001234567), "1.23457E-05");
    assert.equal(generalDisplayText(0.000000001), "0.000000001");
    assert.equal(generalDisplayText(0.0000000001), "1E-10");
    assert.equal(generalDisplayText(12345678901.4), "12345678901");
    assert.equal(generalDisplayText(99999999999.9), "1E+11");
  });

  it("writes a value that is not finite as JavaScript does, and -0 as 0", () => {
    assert.equal(generalDisplayText(Number.NaN), "NaN");
    assert.equal(generalDisplayText(Number.POSITIVE_INFINITY), "Infinity");
    assert.equal(generalDisplayText(-0), "0");
  });
});

describe("TEXT's General section", () => {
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
const LARGEST_EXPONENT = 300;
const SAMPLES = 3000;
// Half a unit in the 6th significant digit, with room for the rounding of the comparison itself.
const ROUNDING_ROOM = 1 + 1e-9;
const halfUnitOfSixthDigit = (number: number): number => 0.5 * 10 ** (Math.floor(Math.log10(number)) - (SCIENTIFIC_DIGITS - 1)) * ROUNDING_ROOM;
const baseSeed = Number(process.env.GENERAL_DISPLAY_SEED ?? Date.now() % 1_000_000);

describe(`generated numbers (seed ${baseSeed})`, () => {
  it("fit the width in decimal form, keep 6 digits in scientific form, lie within half a unit of the 6th significant digit, and mirror their sign", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: SAMPLES }).forEach(() => {
      const exponent = Math.floor(random() * 2 * LARGEST_EXPONENT) - LARGEST_EXPONENT;
      const number = (random() + Number.EPSILON) * 10 ** exponent;
      const text = generalDisplayText(number);
      const context = `seed ${baseSeed}: ${number} as ${text}`;
      const [mantissa = "", writtenExponent] = text.split("E");
      if (writtenExponent === undefined) assert.ok(text.length <= DISPLAY_WIDTH, context);
      else assert.ok(mantissa.replace(".", "").length <= SCIENTIFIC_DIGITS, context);
      assert.ok(Math.abs(Number(text) - number) <= halfUnitOfSixthDigit(number), context);
      assert.equal(generalDisplayText(-number), `-${text}`, context);
    });
  });
});
