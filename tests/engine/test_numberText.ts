// FIXED, DOLLAR and NUMBERVALUE against the examples on Microsoft's pages, and VALUE reading a time.
// The generated check: NUMBERVALUE reads back what FIXED writes. Rerun with NUMBERTEXT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { dollarText, fixedText, numberValueOf } from "../../src/engine/numberText.ts";
import { VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

describe("fixedText", () => {
  it("answers Microsoft's examples", () => {
    assert.equal(fixedText(1234.567, 1, false), "1,234.6");
    assert.equal(fixedText(1234.567, -1, false), "1,230");
    assert.equal(fixedText(-1234.567, -1, true), "-1230");
    assert.equal(fixedText(44.332, 2, false), "44.33");
  });

  it("rounds half away from zero and refuses more than 127 decimals", () => {
    assert.equal(fixedText(0.5, 0, false), "1");
    assert.equal(fixedText(-2.5, 0, false), "-3");
    assert.equal(fixedText(1.005, 2, false), "1.01");
    assert.equal(fixedText(1, 128, false), VALUE_ERROR);
  });

  it("writes up to 127 decimals and numbers from 1e21 in full", () => {
    assert.equal(fixedText(1, 101, false), `1.${"0".repeat(101)}`);
    assert.equal(fixedText(1, 127, true), `1.${"0".repeat(127)}`);
    assert.equal(fixedText(1e21, 2, false), "1,000,000,000,000,000,000,000.00");
    assert.equal(dollarText(-1e21, 0), "($1,000,000,000,000,000,000,000)");
  });

  it("writes 15 significant digits and zeros after them, never a binary tail", () => {
    assert.equal(fixedText(1.234, 20, false), "1.23400000000000000000");
    assert.equal(fixedText(0.1 + 0.2, 17, true), "0.30000000000000000");
    assert.equal(fixedText(Number("123456789012345678"), 0, true), "123456789012346000");
    assert.equal(fixedText(0.000123, 6, false), "0.000123");
    assert.equal(fixedText(0, 3, false), "0.000");
  });
});

describe("dollarText", () => {
  it("answers Microsoft's examples", () => {
    assert.equal(dollarText(1234.567, 2), "$1,234.57");
    assert.equal(dollarText(1234.567, -2), "$1,200");
    assert.equal(dollarText(-1234.567, -2), "($1,200)");
    assert.equal(dollarText(-0.123, 4), "($0.1230)");
    assert.equal(dollarText(99.888, 2), "$99.89");
    assert.equal(dollarText(-0.001, 2), "($0.00)");
  });
});

describe("numberValueOf", () => {
  it("answers Microsoft's examples", () => {
    assert.equal(numberValueOf("2.500,27", ",", "."), 2500.27);
    assert.equal(numberValueOf("3.5%", ".", ","), 0.035);
  });

  it("drops spaces and group separators, and divides by 100 for each trailing %", () => {
    assert.equal(numberValueOf(" 1 234 ", ".", ","), 1234);
    assert.equal(numberValueOf("1,234,567.5", ".", ","), 1234567.5);
    assert.equal(numberValueOf("9%%", ".", ","), 0.0009);
    assert.equal(numberValueOf("", ".", ","), 0);
  });

  it("is #VALUE! for one separator used as both, two decimal separators, a group one after the decimal, or no number", () => {
    assert.equal(numberValueOf("1", ".", "."), VALUE_ERROR);
    assert.equal(numberValueOf("1.2.3", ".", ","), VALUE_ERROR);
    assert.equal(numberValueOf("1.2,3", ".", ","), VALUE_ERROR);
    assert.equal(numberValueOf("x", ".", ","), VALUE_ERROR);
    assert.equal(numberValueOf("%", ".", ","), VALUE_ERROR);
    assert.equal(numberValueOf("1e309", ".", ","), VALUE_ERROR);
  });

  it("reads a separator given as empty text as none", () => {
    assert.equal(numberValueOf("1,234", ".", ""), VALUE_ERROR);
    assert.equal(numberValueOf("1.234", "", ""), VALUE_ERROR);
    assert.equal(numberValueOf("1234", "", ""), 1234);
    assert.equal(numberValueOf("1 234,5", ",", ""), 1234.5);
    assert.equal(numberValueOf("1.234,5", ",", "."), 1234.5);
    assert.equal(numberValueOf("1;234", ".", ","), VALUE_ERROR);
  });
});

describe("through the engine", () => {
  it("FIXED and DOLLAR take two decimals when left out", () => {
    assert.equal(formulaValue("=FIXED(1234.567)"), "1,234.57");
    assert.equal(formulaValue("=DOLLAR(1234.567,1)"), "$1,234.6");
    assert.equal(formulaValue('=NUMBERVALUE("2.500,27",",",".")'), 2500.27);
  });

  it("VALUE reads a time, and a date with a time", () => {
    assert.equal(formulaValue('=VALUE("16:48:00")'), 0.7);
    assert.equal(formulaValue('=VALUE("2020-01-02 12:00")'), 43832.5);
    assert.equal(formulaValue('=VALUE("$1,000")'), 1000);
    assert.equal(formulaValue('=VALUE("x")'), "#VALUE!");
  });

  it("answer an argument's error, and #VALUE! for text that is no number", () => {
    assert.equal(formulaValue("=FIXED(1/0)"), "#DIV/0!");
    assert.equal(formulaValue('=FIXED("x")'), "#VALUE!");
    assert.equal(formulaValue("=NUMBERVALUE(NA())"), "#N/A");
  });
});

const baseSeed = Number(process.env.NUMBERTEXT_SEED ?? Date.now() % 1_000_000);

describe(`FIXED read back (seed ${baseSeed})`, () => {
  it("NUMBERVALUE reads FIXED's text as the rounded number", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 500 }).forEach(() => {
      const number = (random() - 0.5) * 10 ** Math.floor(random() * 10);
      const decimals = Math.floor(random() * 5);
      const text = fixedText(number, decimals, random() < 0.5);
      assert.equal(typeof text, "string");
      const back = numberValueOf(String(text), ".", ",");
      assert.equal(back, Number(Number(back).toFixed(decimals)), `seed ${baseSeed}: ${number} → ${String(text)}`);
      // FIXED rounds the number as Excel holds it, to 15 significant digits, so allow that much more.
      const excelPrecision = Math.abs(number) * 1e-14;
      assert.ok(Math.abs(Number(back) - number) <= 0.5 * 10 ** -decimals + excelPrecision, `seed ${baseSeed}: ${number} → ${String(text)}`);
    });
  });
});
