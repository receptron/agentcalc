// Reading text as a number, a date or a time as Excel does: the decimal range and digits, a date
// without its year, and Japanese dates and times. Expected answers are Excel's where formulon
// recorded them (tests/engine/fixtures/text-value-reading-excel.json).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { decimalTextValue, fitsValueTextLength, MAX_VALUE_TEXT_LENGTH } from "../../src/engine/decimalText.ts";
import { yearlessDateSerial } from "../../src/engine/yearlessDate.ts";
import { japaneseDateSerial, japaneseTimeFraction } from "../../src/engine/japaneseDateText.ts";
import { serialOfWrittenDay, writtenYear } from "../../src/engine/writtenDateParts.ts";
import { generalNumberText } from "../../src/engine/generalNumberText.ts";
import { halfWidthAscii } from "../../src/engine/widthText.ts";
import { formulaNumberText, parseNumericString, valueOfText } from "../../src/engine/numericCoercion.ts";
import { numberValueOf } from "../../src/engine/numberText.ts";
import { spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";

const YEAR = 2026;
const day = (year: number, month: number, date: number): number | null => serialOfWrittenDay(year, month, date);
const US = { preferDDMMYYYY: false, currentYear: YEAR };

describe("decimalTextValue", () => {
  it("keeps 15 significant digits and drops the rest", () => {
    assert.equal(decimalTextValue("9999999999999999"), 9999999999999990);
    assert.equal(decimalTextValue("0.99999999999999999"), 0.999999999999999);
    assert.equal(decimalTextValue("9.999999999999995e307"), 9.99999999999999e307);
    assert.equal(decimalTextValue("1234567890123456789e289"), 1.23456789012345e307);
    assert.equal(decimalTextValue("-1.5"), -1.5);
    assert.equal(decimalTextValue(".5"), 0.5);
    assert.equal(decimalTextValue("5."), 5);
    assert.equal(decimalTextValue("2E+3"), 2000);
  });

  it("reads the first digit's exponent from -309 through 307, a percent folded in first", () => {
    assert.equal(decimalTextValue("9.99999999999999E+307"), 9.99999999999999e307);
    assert.equal(decimalTextValue("0.1e308"), 1e307);
    assert.equal(decimalTextValue("1e309", 1), 1e307);
    assert.equal(decimalTextValue("1e-9", 1), 1e-11);
    assert.equal(decimalTextValue("0.0e309"), 0);
    assert.equal(decimalTextValue("0e-308"), 0);
  });

  it("is null past the range, whatever the digits or a zero", () => {
    ["1e308", "1000e305", "1e-310", "0.1e-309", "9.99e-310", "0e309", "0e-309", "1e-999", "1e99999"].forEach((text) =>
      assert.equal(decimalTextValue(text), null, text),
    );
    assert.equal(decimalTextValue("1e-308", 1), null);
  });

  it("reads a value below the smallest normal number as 0", () => {
    assert.equal(decimalTextValue("1e-309"), 0);
    assert.equal(decimalTextValue("10e-310"), 0);
    assert.equal(decimalTextValue("2.2250738585072014e-308"), 0);
    assert.equal(decimalTextValue("-2.2250738585072014e-308"), 0);
    assert.equal(decimalTextValue("2.22507385850721e-308"), 2.22507385850721e-308);
  });

  it("is null for what is no decimal number", () => {
    ["", ".", "+", "e5", "1e", "1.2.3", "1,000", " 1", "1 ", "abc", "0x10", "Infinity", "NaN", "1e+-2"].forEach((text) =>
      assert.equal(decimalTextValue(text), null, JSON.stringify(text)),
    );
  });

  it("caps the text length at 255 characters", () => {
    assert.equal(fitsValueTextLength("1".padStart(MAX_VALUE_TEXT_LENGTH, " ")), true);
    assert.equal(fitsValueTextLength("1".padStart(MAX_VALUE_TEXT_LENGTH + 1, " ")), false);
    assert.equal(fitsValueTextLength(""), true);
  });
});

describe("the number readers use the range", () => {
  it("parseNumericString, for VALUE, arithmetic, criteria and typed cells", () => {
    assert.equal(parseNumericString("1e308"), null);
    assert.equal(parseNumericString("12345678901234567"), 12345678901234500);
    assert.equal(parseNumericString("1e309%"), 1e307);
    assert.equal(parseNumericString("1".padStart(MAX_VALUE_TEXT_LENGTH + 1, " ")), null);
    assert.equal(parseNumericString("２０２４"), null);
  });

  it("NUMBERVALUE, a trailing percent dividing after the range is checked", () => {
    assert.equal(numberValueOf("1e308", ".", ",", formulaNumberText), spreadsheetError("#VALUE!"));
    assert.equal(numberValueOf("1e309%", ".", ",", formulaNumberText), spreadsheetError("#VALUE!"));
    assert.equal(numberValueOf("1e-999", ".", ",", formulaNumberText), spreadsheetError("#VALUE!"));
    assert.equal(numberValueOf("1".padStart(MAX_VALUE_TEXT_LENGTH + 1, "0"), ".", ",", formulaNumberText), spreadsheetError("#VALUE!"));
    assert.equal(numberValueOf("2.500,27", ",", ".", formulaNumberText), 2500.27);
    assert.equal(numberValueOf("5%", ".", ",", formulaNumberText), 0.05);
  });

  it("a formula's reading takes full-width digits, a typed cell's does not", () => {
    assert.equal(valueOfText("２０２４", US), 2024);
    assert.equal(valueOfText("－２３", US), -23);
    assert.equal(valueOfText("1.5Ｅ３", US), 1500);
    assert.equal(valueOfText("２", US), 2);
    assert.equal(valueOfText("abc", US), null);
  });
});

describe("halfWidthAscii", () => {
  it("turns full-width ASCII and ideographic spaces half width, nothing else", () => {
    assert.equal(halfWidthAscii("１：３０　ＰＭ"), "1:30 PM");
    assert.equal(halfWidthAscii("ｶﾞ ガ 年"), "ｶﾞ ガ 年");
    assert.equal(halfWidthAscii("plain"), "plain");
    assert.equal(halfWidthAscii(""), "");
  });
});

describe("generalNumberText of a value too small to be normal", () => {
  it("writes 0 with its sign, and leaves the smallest normal number as it is", () => {
    assert.equal(generalNumberText(Math.exp(-720)), "0");
    assert.equal(generalNumberText(-Math.exp(-720)), "-0");
    assert.equal(generalNumberText(Number.MIN_VALUE), "0");
    assert.equal(generalNumberText(2.2250738585072014e-308), "2.2250738585072E-308");
    assert.equal(generalNumberText(0), "0");
  });
});

describe("yearlessDateSerial", () => {
  it("reads a month and day by number in the current year, spaces around the slash allowed", () => {
    assert.equal(yearlessDateSerial("1/13", YEAR), day(YEAR, 1, 13));
    assert.equal(yearlessDateSerial("1 / 2", YEAR), day(YEAR, 1, 2));
    assert.equal(yearlessDateSerial("12/31", YEAR), day(YEAR, 12, 31));
  });

  it("refuses a month by number that is no month, or a second number no day of it can be", () => {
    ["13/1", "0/1", "32/12", "31/4", "2026/1", "2/30", "1/0", "1/2026", "12/32", "1/2-", "/1/2", "1/", "1.13"].forEach((text) =>
      assert.equal(yearlessDateSerial(text, YEAR), null, text),
    );
  });

  it("reads a month by name, three or more letters of it, then a day or else a year", () => {
    assert.equal(yearlessDateSerial("Jan 2", YEAR), day(YEAR, 1, 2));
    assert.equal(yearlessDateSerial("Jan1", YEAR), day(YEAR, 1, 1));
    assert.equal(yearlessDateSerial("Jan-1", YEAR), day(YEAR, 1, 1));
    assert.equal(yearlessDateSerial("January 31", YEAR), day(YEAR, 1, 31));
    assert.equal(yearlessDateSerial("Sept 2", YEAR), day(YEAR, 9, 2));
    assert.equal(yearlessDateSerial("Januar 2", YEAR), day(YEAR, 1, 2));
    assert.equal(yearlessDateSerial("Jan 32", YEAR), 11689);
    assert.equal(yearlessDateSerial("Jan 0", YEAR), 36526);
    assert.equal(yearlessDateSerial("Jan 2026", YEAR), 46023);
    assert.equal(yearlessDateSerial("Feb 30", YEAR), day(1930, 2, 1));
  });

  it("reads a day then a month name in the current year, a day it has only", () => {
    assert.equal(yearlessDateSerial("2 Jan", YEAR), day(YEAR, 1, 2));
    assert.equal(yearlessDateSerial("26-Jan", YEAR), day(YEAR, 1, 26));
    assert.equal(yearlessDateSerial("32 Jan", YEAR), null);
  });

  it("refuses names that are no month's start, a dot, three digits, and other text", () => {
    ["Jui 2", "Ma 1", "Jan.2", "Jan 100", "Mrz 2", "Janx 2", "", "Jan", "2", "abc 1", "Jan 1, 2026", "Jan 1 2026"].forEach((text) =>
      assert.equal(yearlessDateSerial(text, YEAR), null, JSON.stringify(text)),
    );
  });
});

describe("japaneseDateSerial", () => {
  it("reads an era date, counting on past the era's end", () => {
    assert.equal(japaneseDateSerial("令和6年4月1日", YEAR), 45383);
    assert.equal(japaneseDateSerial("平成31年4月30日", YEAR), 43585);
    assert.equal(japaneseDateSerial("平成32年4月30日", YEAR), 43951);
    assert.equal(japaneseDateSerial("令和1年4月30日", YEAR), 43585);
    assert.equal(japaneseDateSerial("明治33年1月1日", YEAR), 1);
    assert.equal(japaneseDateSerial("大正15年12月25日", YEAR), 9856);
    assert.equal(japaneseDateSerial("昭和64年1月8日", YEAR), 32516);
  });

  it("reads a year, month and day, or a month and day in the current year", () => {
    assert.equal(japaneseDateSerial("2024年1月1日", YEAR), 45292);
    assert.equal(japaneseDateSerial("1月2日", YEAR), day(YEAR, 1, 2));
  });

  it("refuses year 0, 元, a year before 1900, a day the month lacks, and other forms", () => {
    ["令和0年5月1日", "令和元年5月1日", "明治32年12月31日", "令和6年2月30日", "令和6.4.1", "令和6/4/1", "2024年03月15", "13月1日", "R8.1.2", "", "1月"].forEach(
      (text) => assert.equal(japaneseDateSerial(text, YEAR), null, JSON.stringify(text)),
    );
  });
});

describe("japaneseTimeFraction", () => {
  it("reads hours and minutes, perhaps seconds", () => {
    assert.equal(japaneseTimeFraction("8時30分"), 0.3541666666666667);
    assert.equal(japaneseTimeFraction("8時30分15秒"), 0.35434027777777777);
    assert.equal(japaneseTimeFraction("12時00分"), 0.5);
  });

  it("refuses a part out of range and other forms", () => {
    ["24時00分", "8時60分", "8時30分60秒", "8時", "30分", "8:30", "", "8時30"].forEach((text) =>
      assert.equal(japaneseTimeFraction(text), null, JSON.stringify(text)),
    );
  });
});

describe("writtenYear", () => {
  it("reads two digits in their century, four as written, none as the current year", () => {
    assert.equal(writtenYear("29", YEAR), 2029);
    assert.equal(writtenYear("30", YEAR), 1930);
    assert.equal(writtenYear("0", YEAR), 2000);
    assert.equal(writtenYear("2026", YEAR), 2026);
    assert.equal(writtenYear("", YEAR), YEAR);
  });
});
