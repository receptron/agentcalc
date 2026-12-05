// A TEXT format section mixing date codes with digit placeholders is #VALUE! in Excel (#577).
// Recorded answer: IronCalc's xlsx/tests/calc_tests/TEXT/TEXT.xlsx (saved by Excel), sheet DATES,
// column G: `=TEXT(serial,"mm###")` is #VALUE! on every row. formulon (number_format_section.cpp)
// and IronCalc (formatter/parser.rs) both reject a section holding a date token and a digit token.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { chosenSectionMixes, mixesDateAndDigits } from "../../src/engine/mixedFormatCode.ts";
import { readBeside, seededRandom } from "./textCellRead.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";

const isValueError = (result: unknown): boolean => isSpreadsheetErrorValue(result) && result.code === "#VALUE!";

describe("mixesDateAndDigits", () => {
  it("finds a date or time part beside a digit placeholder", () => {
    ["mm###", "yyyy 0", "0.00 d", "#,##0 USD", "h:mm 0", "[h] 0", "? ss", "0 AM/PM", "0 a/p", "0 A/P", "dd#"].forEach((code) =>
      assert.equal(mixesDateAndDigits(code), true, code),
    );
  });

  it("leaves pure date codes, fractions of a second included", () => {
    ["yyyy-mm-dd", "h:mm:ss.000", "[ss].00", "mm:ss.0", "dddd", "[h]:mm"].forEach((code) => assert.equal(mixesDateAndDigits(code), false, code));
  });

  it("leaves number codes whose letters are quoted, escaped, bracketed or no date part", () => {
    [
      '0.00 "days"',
      "0.00 \\d",
      "#,##0.0 kg",
      "0.00E+00",
      "[Red]#,##0",
      "[$-409]#,##0",
      "[>=100]0",
      "[DBNum1]0",
      "General",
      "t0.0",
      "0 a",
      "0 p",
      "#,##0;-#,##0;Zero",
    ].forEach((code) => assert.equal(mixesDateAndDigits(code), false, code));
  });

  it("answers false for an empty code and for text alone", () => {
    ["", "abc", '"mm###"', "@"].forEach((code) => assert.equal(mixesDateAndDigits(code), false, code));
  });
});

describe("chosenSectionMixes — only the section the value falls in", () => {
  it("looks at the positive, negative or zero section the value takes", () => {
    assert.equal(chosenSectionMixes(1, "0;mm###"), false);
    assert.equal(chosenSectionMixes(-1, "0;mm###"), true);
    assert.equal(chosenSectionMixes(0, "0;0;dd0"), true);
    assert.equal(chosenSectionMixes(0, "mmmm;0;mmmm"), false);
  });

  it("ignores the text section and answers false past four sections", () => {
    assert.equal(chosenSectionMixes(5, "0;0;0;mm###"), false);
    assert.equal(chosenSectionMixes(5, "0;0;0;@;mm###"), false);
  });
});

describe("TEXT with a mixed section", () => {
  it("is #VALUE! on every row the Excel workbook records", () => {
    const serials = [41181, 41304, 41427, 1, 100, 2958465, 2958466, -1];
    const results = readBeside(
      "",
      serials.map((serial) => `=TEXT(${serial},"mm###")`),
    );
    results.forEach((result, index) => assert.ok(isValueError(result), `${serials[index]}: ${String(result)}`));
  });

  it("still renders the same digits and dates in separate sections", () => {
    assert.deepEqual(readBeside("", ['=TEXT(5,"0;mmmm")', '=TEXT(45672,"yyyy-mm-dd")', '=TEXT(1.5,"[h]:mm:ss.00")']), ["5", "2025-01-15", "36:00:00.00"]);
  });

  it("is #VALUE! for a generated mix of one date part and one digit placeholder, in either order", () => {
    const random = seededRandom(577);
    const parts = ["y", "yy", "yyyy", "m", "mm", "mmm", "d", "dd", "h", "hh", "s", "ss"];
    const digits = ["0", "#", "?", "00", "#,##0", "0.0"];
    const formulas = Array.from({ length: 40 }, () => {
      const part = parts[Math.floor(random() * parts.length)];
      const digit = digits[Math.floor(random() * digits.length)];
      const code = random() < 0.5 ? `${part} ${digit}` : `${digit} ${part}`;
      return `=TEXT(${Math.floor(random() * 50000) + 1},"${code}")`;
    });
    readBeside("", formulas).forEach((result, index) => assert.ok(isValueError(result), `${formulas[index]}: ${String(result)}`));
  });
});
