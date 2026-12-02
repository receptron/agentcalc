// A number becomes text as Excel's General writes it (#463): at most 15 significant digits, and
// scientific form `1E+21` / `1E-07` outside 1E-06 to below 1E+15. Rerun with GENERAL_TEXT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { generalNumberText } from "../../src/engine/generalNumberText.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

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

  it("writes scientific form from 1E+15 and below 1E-06, as Excel writes it", () => {
    assert.equal(generalNumberText(1e15), "1E+15");
    assert.equal(generalNumberText(999999999999999), "999999999999999");
    assert.equal(generalNumberText(999999999999999.9), "1E+15");
    assert.equal(generalNumberText(1e21), "1E+21");
    assert.equal(generalNumberText(2 ** 60), "1.15292150460685E+18");
    assert.equal(generalNumberText(1e-7), "1E-07");
    assert.equal(generalNumberText(-1.5e-7), "-1.5E-07");
    assert.equal(generalNumberText(1e-300), "1E-300");
    assert.equal(generalNumberText(Number.MAX_VALUE), "1.79769313486232E+308");
  });
});

describe("a calculated number as text in a formula", () => {
  it("joined with &", () => {
    assert.equal(formulaValue('=0.1+0.2&""'), "0.3");
    assert.equal(formulaValue('=1/3&""'), "0.333333333333333");
    assert.equal(formulaValue('=1E21&""'), "1E+21");
    assert.equal(formulaValue('=2^60&""'), "1.15292150460685E+18");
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

  it("written by TEXT's General", () => {
    assert.equal(formulaValue('=TEXT(0.1+0.2,"General")'), "0.3");
    assert.equal(formulaValue('=TEXT(1E-7,"General")'), "1E-07");
    assert.equal(formulaValue('=TEXT(-1/3,"General;(General)")'), "(0.333333333333333)");
  });

  it("leaves the number itself as it was", () => {
    assert.equal(formulaValue("=0.1+0.2"), 0.1 + 0.2);
    assert.equal(formulaValue("=(0.1+0.2)*3"), (0.1 + 0.2) * 3);
  });
});

const baseSeed = Number(process.env.GENERAL_TEXT_SEED ?? Date.now() % 1_000_000);
const significantDigits = (text: string): number => (text.split("E")[0] ?? "").replace(/[-.]/g, "").replace(/^0+/, "").length;

describe(`the text read back is the number to 15 significant digits (seed ${baseSeed})`, () => {
  it("for generated numbers", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 2000 }).forEach(() => {
      const exponent = Math.floor(random() * 2 * LARGEST_EXPONENT) - LARGEST_EXPONENT;
      const number = (random() - 0.5) * 2 * 10 ** exponent;
      const text = generalNumberText(number);
      const context = `seed ${baseSeed}: ${number} as ${text}`;
      assert.equal(Number(text), Number(number.toPrecision(SIGNIFICANT_DIGITS)), context);
      assert.ok(significantDigits(text) <= SIGNIFICANT_DIGITS, context);
      assert.doesNotMatch(text, /e/, context);
    });
  });
});
