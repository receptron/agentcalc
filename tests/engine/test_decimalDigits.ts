// DECIMAL's text reading (#879): leading spaces skipped, a 0x prefix skipped in radix 16, #VALUE! past 255
// characters. The generated check: the answer for any text and radix is the answer for its digits alone
// (the text without leading spaces and, in radix 16, without the prefix), each digit read in the radix.
// Rerun with DECIMAL_SEED=<seed>. Excel's recorded answers: tests/engine/fixtures/decimal-text-excel.json.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { decimalDigitText, LONGEST_DECIMAL_TEXT } from "../../src/engine/functions/decimalDigits.ts";
import { decimalValue } from "../../src/engine/functions/numeral-math.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const seed = Number(process.env["DECIMAL_SEED"] ?? Date.now() % 1_000_000);
const GENERATED_CASES = 20000;
const LONGEST_SHORT_TEXT = 6;
const LONG_TEXT_SHARE = 0.05;
const LONG_TEXT_SPREAD = 20;
const PARTS = ["0", "1", "7", "9", "a", "F", "z", "x", "X", "0x", "0X", " ", "  ", "+", "-", ".", "\t", " ", "h", "ff"];
const RADIXES = [1, 1.9, 2, 2.5, 8, 10, 15.9, 16, 16.5, 17, 33, 34, 36, 36.9, 37, -16, 0];
const LOWEST_RADIX = 2;
const HIGHEST_RADIX = 36;
const HEXADECIMAL_RADIX = 16;

describe("decimalDigitText", () => {
  it("skips leading spaces, keeps trailing and inner ones", () => {
    assert.deepEqual(
      [" 1", "  ", " ", "", "1 ", " 1 0"].map((text) => decimalDigitText(text, 2)),
      ["1", "", "", "", "1 ", "1 0"],
    );
  });

  it("skips a 0x prefix in radix 16 only, after the spaces", () => {
    assert.deepEqual(
      ["0x1F", "0X1f", " 0x1F", "0x", "x1F", "00x1"].map((text) => decimalDigitText(text, 16)),
      ["1F", "1f", "1F", "", "x1F", "00x1"],
    );
    assert.equal(decimalDigitText("0x1F", 34), "0x1F");
  });

  it("refuses text past the length limit with #VALUE!, spaces counted", () => {
    assert.equal(decimalDigitText("1".repeat(LONGEST_DECIMAL_TEXT), 2), "1".repeat(LONGEST_DECIMAL_TEXT));
    assert.equal(String(decimalDigitText("1".repeat(LONGEST_DECIMAL_TEXT + 1), 2)), "#VALUE!");
    assert.equal(String(decimalDigitText(" ".repeat(LONGEST_DECIMAL_TEXT) + "1", 2)), "#VALUE!");
  });
});

describe("decimalValue edges", () => {
  it("keeps #NUM! for a sign, a trailing space, a non-digit and a radix outside 2 to 36", () => {
    const answers = [
      ["+0", 16],
      ["-0", 10],
      ["1 ", 10],
      ["FF ", 16],
      [" 1", 10],
      ["0x1F", 17],
      ["1", 1],
      ["1", 37],
    ] as const;
    answers.forEach(([text, radix]) => assert.equal(String(decimalValue(text, radix)), "#NUM!", `${JSON.stringify(text)} in ${radix}`));
  });

  it("checks the radix before the length", () => {
    assert.equal(String(decimalValue("1".repeat(LONGEST_DECIMAL_TEXT + 1), 1)), "#NUM!");
  });
});

describe("Excel's recorded DECIMAL cases", () => {
  recordedCases("decimal-text-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

const generatedText = (random: Random): string => {
  if (random() >= LONG_TEXT_SHARE) return Array.from({ length: Math.floor(random() * LONGEST_SHORT_TEXT) }, () => pick(random, PARTS)).join("");
  const length = LONGEST_DECIMAL_TEXT - LONG_TEXT_SPREAD / 2 + Math.floor(random() * LONG_TEXT_SPREAD);
  return Array.from({ length }, () => pick(random, ["1", " "])).join("");
};

/** The digits alone: no leading spaces, and no 0x prefix in radix 16. */
const digitsAlone = (text: string, base: number): string => {
  const unspaced = text.replace(/^ +/, "");
  return base === HEXADECIMAL_RADIX ? unspaced.replace(/^0x/i, "") : unspaced;
};

/** Each digit read in `base`, left to right; #NUM! for any other character or an overflow. */
const digitReading = (digits: string, base: number): string => {
  const values = Array.from(digits.toUpperCase()).map((char) => parseInt(char, base));
  if (values.some(Number.isNaN)) return "#NUM!";
  const value = values.reduce((sum, digit) => sum * base + digit, 0);
  return Number.isFinite(value) ? String(value) : "#NUM!";
};

const expectedAnswer = (text: string, radix: number): string => {
  const base = Math.trunc(radix);
  if (base < LOWEST_RADIX || base > HIGHEST_RADIX) return "#NUM!";
  if (text.length > LONGEST_DECIMAL_TEXT) return "#VALUE!";
  return digitReading(digitsAlone(text, base), base);
};

describe(`DECIMAL over generated text (seed ${seed})`, () => {
  it("answers what the digits alone read in the radix", () => {
    const random = seededRandom(seed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const [text, radix] = [generatedText(random), pick(random, RADIXES)];
      assert.equal(String(decimalValue(text, radix)), expectedAnswer(text, radix), `seed ${seed}: ${JSON.stringify(text)} in ${radix}`);
    });
  });
});
