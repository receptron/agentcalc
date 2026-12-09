// FIXED, DOLLAR and NUMBERVALUE against the examples on Microsoft's pages, and VALUE reading a time.
// The generated checks: NUMBERVALUE reads back what FIXED writes, and a grouped number in any separators,
// digits and percents. Rerun with NUMBERTEXT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { dollarText, fixedText, numberValueOf } from "../../src/engine/numberText.ts";
import { VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { formulaNumberText } from "../../src/engine/numericCoercion.ts";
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
    assert.equal(numberValueOf("2.500,27", ",", ".", formulaNumberText), 2500.27);
    assert.equal(numberValueOf("3.5%", ".", ",", formulaNumberText), 0.035);
  });

  it("drops spaces and group separators, and divides by 100 for each trailing %", () => {
    assert.equal(numberValueOf(" 1 234 ", ".", ",", formulaNumberText), 1234);
    assert.equal(numberValueOf("1,234,567.5", ".", ",", formulaNumberText), 1234567.5);
    assert.equal(numberValueOf("9%%", ".", ",", formulaNumberText), 0.0009);
    assert.equal(numberValueOf("", ".", ",", formulaNumberText), 0);
    assert.equal(numberValueOf("%", ".", ",", formulaNumberText), 0);
    assert.equal(numberValueOf(",,", ".", ",", formulaNumberText), 0);
  });

  it("is #VALUE! for one separator used as both, two decimal separators, a group one after the decimal, or no number", () => {
    assert.equal(numberValueOf("1", ".", ".", formulaNumberText), VALUE_ERROR);
    assert.equal(numberValueOf("1.2.3", ".", ",", formulaNumberText), VALUE_ERROR);
    assert.equal(numberValueOf("1.2,3", ".", ",", formulaNumberText), VALUE_ERROR);
    assert.equal(numberValueOf("x", ".", ",", formulaNumberText), VALUE_ERROR);
    assert.equal(numberValueOf("1e309", ".", ",", formulaNumberText), VALUE_ERROR);
  });

  it("is #VALUE! for an empty decimal separator, and reads an empty group one as none", () => {
    assert.equal(numberValueOf("1.234", "", "", formulaNumberText), VALUE_ERROR);
    assert.equal(numberValueOf("1234", "", "", formulaNumberText), VALUE_ERROR);
    assert.equal(numberValueOf("1 234,5", ",", "", formulaNumberText), 1234.5);
    assert.equal(numberValueOf("1.234,5", ",", ".", formulaNumberText), 1234.5);
    assert.equal(numberValueOf("1;234", ".", ",", formulaNumberText), VALUE_ERROR);
  });

  it("reads what is left as the reader does: grouping kept when another group separator is given", () => {
    assert.equal(numberValueOf("1,234", ".", "", formulaNumberText), 1234);
    assert.equal(numberValueOf("1,500", ".", ";", formulaNumberText), 1500);
    assert.equal(numberValueOf("5€%", ".", ",", formulaNumberText), 0.05);
    assert.equal(numberValueOf("%5%%", ".", ",", formulaNumberText), 0.000005);
    assert.equal(
      numberValueOf("1,:30", ".", ",", (text) => (text === "1:30" ? 1 : null)),
      1,
    );
  });

  it("reads Arabic-Indic, Thai and Ethiopic digits once the separators are matched, and removes only ASCII spaces", () => {
    assert.equal(numberValueOf("١٢٣.٥", ".", ",", formulaNumberText), 123.5);
    assert.equal(numberValueOf("๑๒๓", ".", ",", formulaNumberText), 123);
    assert.equal(numberValueOf("፩፩", ".", ",", formulaNumberText), 11);
    assert.equal(numberValueOf("1٢5", "٢", ",", formulaNumberText), 1.5);
    assert.equal(numberValueOf("1\t2\n3", ".", ",", formulaNumberText), 123);
    ["1　2", "1\u00a0234", "1，5"].forEach((text) => assert.equal(numberValueOf(text, ".", ",", formulaNumberText), VALUE_ERROR, text));
  });
});

describe("through the engine", () => {
  it("FIXED takes two decimals when left out, DOLLAR none", () => {
    assert.equal(formulaValue("=FIXED(1234.567)"), "1,234.57");
    assert.equal(formulaValue("=DOLLAR(1234.567,1)"), "¥1,234.6");
    assert.equal(formulaValue("=DOLLAR(1234.567)"), "¥1,235");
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

  it("NUMBERVALUE's left-out group separator is . beside a decimal , and the rest reads as VALUE does", () => {
    assert.equal(formulaValue('=NUMBERVALUE("3,14",",")'), 3.14);
    assert.equal(formulaValue('=NUMBERVALUE(1.5,",")'), 15);
    assert.equal(formulaValue('=NUMBERVALUE("2024-03-15")'), 45366);
    assert.equal(formulaValue('=NUMBERVALUE("(¥1)%")'), -0.01);
    assert.equal(formulaValue('=NUMBERVALUE("¥(1)")'), -1);
    assert.equal(formulaValue('=VALUE("¥(1)")'), -1);
    assert.equal(formulaValue('=VALUE("¥(€1)")'), "#VALUE!");
  });

  it("NUMBERVALUE leaves full-width forms and other spaces to VALUE's reading, and takes only ASCII percents off", () => {
    assert.equal(formulaValue('=NUMBERVALUE("２０２４.５", ".")'), 2024.5);
    assert.equal(formulaValue('=NUMBERVALUE("＄５")'), 5);
    assert.equal(formulaValue('=NUMBERVALUE("５％%")'), 0.0005);
    assert.equal(formulaValue('=NUMBERVALUE("-　5")'), -5);
    ['=NUMBERVALUE("５％％")', '=NUMBERVALUE("1　2")', '=NUMBERVALUE("1，5",",")'].forEach((formula) =>
      assert.equal(formulaValue(formula), "#VALUE!", formula),
    );
  });
});

const baseSeed = Number(process.env["NUMBERTEXT_SEED"] ?? Date.now() % 1_000_000);

describe(`FIXED read back (seed ${baseSeed})`, () => {
  it("NUMBERVALUE reads FIXED's text as the rounded number", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 500 }).forEach(() => {
      const number = (random() - 0.5) * 10 ** Math.floor(random() * 10);
      const decimals = Math.floor(random() * 5);
      const text = fixedText(number, decimals, random() < 0.5);
      assert.equal(typeof text, "string");
      const back = numberValueOf(String(text), ".", ",", formulaNumberText);
      assert.equal(back, Number(Number(back).toFixed(decimals)), `seed ${baseSeed}: ${number} → ${String(text)}`);
      // FIXED rounds the number as Excel holds it, to 15 significant digits, so allow that much more.
      const excelPrecision = Math.abs(number) * 1e-14;
      assert.ok(Math.abs(Number(back) - number) <= 0.5 * 10 ** -decimals + excelPrecision, `seed ${baseSeed}: ${number} → ${String(text)}`);
    });
  });
});

const ARABIC_INDIC_ZERO = 0x0660;
const SEPARATOR_PAIRS: readonly [string, string][] = [
  [".", ","],
  [",", "."],
  [",", " "],
  [".", "'"],
];

/** `digits` in Arabic-Indic digits. */
const arabicIndic = (digits: string): string => digits.replace(/\d/g, (digit) => String.fromCodePoint(ARABIC_INDIC_ZERO + Number(digit)));

describe(`NUMBERVALUE over generated separators (seed ${baseSeed})`, () => {
  it("reads a grouped number back in any separators, digits and percents, and refuses a no-break space inside it", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 500 }).forEach(() => {
      const [decimal, group] = SEPARATOR_PAIRS[Math.floor(random() * SEPARATOR_PAIRS.length)] ?? [".", ","];
      const [whole, fraction] = [String(Math.floor(random() * 1e9)), String(Math.floor(random() * 1000))];
      const written = `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, group)}${decimal}${fraction}`;
      const percents = Math.floor(random() * 3);
      const text = `${random() < 0.5 ? arabicIndic(written) : written}${"%".repeat(percents)}`;
      const expected = Number(`${whole}.${fraction}`) / 100 ** percents;
      assert.equal(numberValueOf(text, decimal, group, formulaNumberText), expected, `seed ${baseSeed}: ${text}`);
      assert.equal(numberValueOf(`${text.slice(0, 1)}\u00a0${text.slice(1)}`, decimal, group, formulaNumberText), VALUE_ERROR, text);
    });
  });
});
