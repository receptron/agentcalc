// FIXED, DOLLAR, USDOLLAR and TEXT answer #VALUE! when they would write a number as more than 255 characters,
// the sign, separators and decimals counted (#809). The generated check: each answer is the written
// text when it fits and #VALUE! when it does not. Rerun with FORMATTED_LENGTH_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { MAX_FORMATTED_TEXT_LENGTH, withinFormattedTextLength } from "../../src/engine/formattedTextLength.ts";
import { SpreadsheetEngine, type SheetData } from "../../src/engine/index.ts";
import { dollarText, fixedText, yenText } from "../../src/engine/numberText.ts";
import { formatWithPattern } from "../../src/engine/textFormat.ts";
import { NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { cellAt } from "./cellAccess.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";
import "../../src/engine/functions/index.ts";

const GENERATED = 400;
const LOWEST_DECIMALS = -300;
const HIGHEST_DECIMALS = 127;
const LARGEST_EXPONENT = 307;
const TEXT_FORMATS = ["0", "#,##0", "0.00", "#,##0.0000000", "0.00E+00", "$#,##0.00", "0%"] as const;
const VALUE_TEXT = "#VALUE!";

const digits = (count: number): string => "9".repeat(count);

describe("FIXED, DOLLAR and TEXT past 255 characters, against Excel's recorded answers", () => {
  recordedCases("formatted-text-length-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

describe("withinFormattedTextLength", () => {
  it("keeps text up to 255 characters", () => {
    assert.equal(MAX_FORMATTED_TEXT_LENGTH, 255);
    assert.equal(withinFormattedTextLength(digits(254)), digits(254));
    assert.equal(withinFormattedTextLength(digits(255)), digits(255));
    assert.equal(withinFormattedTextLength(`-${digits(254)}`), `-${digits(254)}`);
    assert.equal(withinFormattedTextLength(""), "");
  });

  it("refuses text of 256 characters and more", () => {
    assert.equal(withinFormattedTextLength(digits(256)), VALUE_ERROR);
    assert.equal(withinFormattedTextLength(`-${digits(255)}`), VALUE_ERROR);
    assert.equal(withinFormattedTextLength(`$${digits(255)}`), VALUE_ERROR);
    assert.equal(withinFormattedTextLength(digits(1000)), VALUE_ERROR);
  });

  it("passes an error through", () => {
    assert.equal(withinFormattedTextLength(VALUE_ERROR), VALUE_ERROR);
    assert.equal(withinFormattedTextLength(NUM_ERROR), NUM_ERROR);
  });
});

describe("FIXED, DOLLAR and TEXT at 254, 255 and 256 characters", () => {
  it("writes FIXED up to 255 characters and refuses one more", () => {
    assert.equal(formulaValue('=FIXED(VALUE("1E+253"),0,TRUE)'), `1${"0".repeat(253)}`);
    assert.equal(formulaValue('=FIXED(VALUE("-1E+253"),0,TRUE)'), `-1${"0".repeat(253)}`);
    assert.equal(formulaValue('=FIXED(VALUE("1E+253"),1,TRUE)'), VALUE_TEXT);
    assert.equal(formulaValue('=FIXED(VALUE("-1E+254"),0,TRUE)'), VALUE_TEXT);
  });

  it("counts USDOLLAR's sign, brackets and separators", () => {
    // 190 digits are 253 characters with their commas: 254 with the dollar sign, 256 in brackets.
    assert.equal(formulaValue('=USDOLLAR(VALUE("1E+189"),0)'), `$1${",000".repeat(63)}`);
    assert.equal(formulaValue('=USDOLLAR(VALUE("-1E+189"),0)'), VALUE_TEXT);
    assert.equal(formulaValue('=USDOLLAR(VALUE("1E+190"),0)'), `$10${",000".repeat(63)}`);
    assert.equal(formulaValue('=USDOLLAR(VALUE("1E+191"),0)'), VALUE_TEXT);
  });

  it("counts DOLLAR's yen sign, minus and separators", () => {
    // 190 digits are 253 characters with their commas: 254 after the yen sign, 255 with the minus.
    assert.equal(formulaValue('=DOLLAR(VALUE("1E+189"))'), `¥1${",000".repeat(63)}`);
    assert.equal(formulaValue('=DOLLAR(VALUE("-1E+189"))'), `¥-1${",000".repeat(63)}`);
    assert.equal(formulaValue('=DOLLAR(VALUE("-1E+190"))'), VALUE_TEXT);
    assert.equal(formulaValue('=DOLLAR(VALUE("1E+191"))'), VALUE_TEXT);
  });

  it("counts TEXT's decimals and separators", () => {
    assert.equal(formulaValue('=TEXT(VALUE("1E+251"),"0.00")'), `1${"0".repeat(251)}.00`);
    assert.equal(formulaValue('=TEXT(VALUE("1E+252"),"0.00")'), VALUE_TEXT);
    assert.equal(formulaValue('=TEXT(VALUE("-1E+253"),"0")'), `-1${"0".repeat(253)}`);
  });

  it("leaves short answers and errors as they were", () => {
    assert.equal(formulaValue("=FIXED(1234.567,1)"), "1,234.6");
    assert.equal(formulaValue("=DOLLAR(-1234.567,-2)"), "¥-1,200");
    assert.equal(formulaValue("=USDOLLAR(-1234.567,-2)"), "($1,200)");
    assert.equal(formulaValue('=TEXT(1,"0."&REPT("0",127))'), `1.${"0".repeat(127)}`);
    assert.equal(formulaValue("=FIXED(1,128)"), VALUE_TEXT);
  });
});

/** What `formula` answers in B1 beside `value` in A1. */
const answerBeside = (value: number, formula: string): CellValue =>
  cellAt(new SpreadsheetEngine().calculate({ name: "S", data: [[{ v: value }, { v: formula }]] } satisfies SheetData).data, 0, 1);

/** A value of any size: huge, small or ordinary, of either sign. */
const generatedValue = (random: Random): number => {
  const exponent = Math.floor(random() * (2 * LARGEST_EXPONENT + 1)) - LARGEST_EXPONENT;
  const sign = random() < 0.5 ? -1 : 1;
  return sign * (1 + random() * 9) * 10 ** exponent;
};

const generatedDecimals = (random: Random): number => LOWEST_DECIMALS + Math.floor(random() * (HIGHEST_DECIMALS - LOWEST_DECIMALS + 1));

/** The written text when it fits in 255 characters, else what the sheet shows for #VALUE!. */
const expectedAnswer = (written: string | SpreadsheetError | null): string =>
  typeof written === "string" && written.length <= MAX_FORMATTED_TEXT_LENGTH ? written : VALUE_TEXT;

describe("generated values: the written text when it fits, else #VALUE!", () => {
  const seed = Number(process.env.FORMATTED_LENGTH_SEED ?? Date.now());
  const random = seededRandom(seed);

  it(`FIXED, DOLLAR, USDOLLAR and TEXT (seed ${seed})`, () => {
    Array.from({ length: GENERATED }).forEach(() => {
      const [value, decimals, noCommas, format] = [generatedValue(random), generatedDecimals(random), random() < 0.5, pick(random, TEXT_FORMATS)];
      const label = `${value} ${decimals} ${noCommas} ${format} seed ${seed}`;
      assert.equal(answerBeside(value, `=FIXED(A1,${decimals},${noCommas})`), expectedAnswer(fixedText(value, decimals, noCommas)), `FIXED ${label}`);
      assert.equal(answerBeside(value, `=DOLLAR(A1,${decimals})`), expectedAnswer(yenText(value, decimals)), `DOLLAR ${label}`);
      assert.equal(answerBeside(value, `=USDOLLAR(A1,${decimals})`), expectedAnswer(dollarText(value, decimals)), `USDOLLAR ${label}`);
      assert.equal(answerBeside(value, `=TEXT(A1,"${format}")`), expectedAnswer(formatWithPattern(value, format)), `TEXT ${label}`);
    });
  });
});
