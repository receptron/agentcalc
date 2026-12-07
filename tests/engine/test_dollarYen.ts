// DOLLAR as ja-JP Excel writes it (#937): a yen sign, no decimals when left out, a minus after the sign.
// USDOLLAR keeps the dollar form in every locale. The generated check: DOLLAR's text is USDOLLAR's with
// the symbol and the negative form swapped. Rerun with DOLLAR_YEN_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine, type SheetData } from "../../src/engine/index.ts";
import { dollarText, yenText } from "../../src/engine/numberText.ts";
import { VALUE_ERROR, type SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { cellAt } from "./cellAccess.ts";
import { expectAll } from "./formulaAnswers.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import "../../src/engine/functions/index.ts";

const GENERATED = 600;
const LARGEST_EXPONENT = 20;
const LOWEST_DECIMALS = -20;
const HIGHEST_DECIMALS = 130;
const TINY_SHARE = 0.1;
const TINY_EXPONENT = -300;
const VALUE_TEXT = "#VALUE!";

describe("DOLLAR in ja-JP: answers Excel recorded", () => {
  recordedCases("dollar-yen-ja-excel.json").forEach((recorded, index) => {
    it(`#${index} ${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

describe("yenText", () => {
  it("writes a yen sign, commas and the decimals asked for", () => {
    assert.equal(yenText(1234.5, 0), "¥1,235");
    assert.equal(yenText(1234.5, 2), "¥1,234.50");
    assert.equal(yenText(1234.5, -2), "¥1,200");
    assert.equal(yenText(0, 0), "¥0");
    assert.equal(yenText(1e15, 0), "¥1,000,000,000,000,000");
  });
  it("writes a minus after the sign by the sign before rounding with zero or more decimals", () => {
    assert.equal(yenText(-1234.5, 0), "¥-1,235");
    assert.equal(yenText(-0.4, 0), "¥-0");
    assert.equal(yenText(-0.001, 2), "¥-0.00");
    assert.equal(yenText(0.4, 0), "¥0");
    assert.equal(yenText(-0, 0), "¥0");
  });
  it("writes a minus by the rounded sign with negative decimals", () => {
    assert.equal(yenText(-4, -1), "¥0");
    assert.equal(yenText(-5, -1), "¥-10");
    assert.equal(yenText(-49, -2), "¥0");
    assert.equal(yenText(-4, -1.5), "¥0");
  });
  it("is #VALUE! past 127 decimals, a near-whole count snapped first", () => {
    assert.equal(yenText(1, 127.5), `¥1.${"0".repeat(127)}`);
    assert.equal(yenText(1, 128), VALUE_ERROR);
    assert.equal(yenText(-1, 127.9999999), VALUE_ERROR);
  });
});

describe("through the engine", () => {
  it("DOLLAR takes no decimals when left out, USDOLLAR two", () =>
    expectAll([
      ["=DOLLAR(1234.567)", "¥1,235"],
      ["=DOLLAR(-1234.567)", "¥-1,235"],
      ["=USDOLLAR(1234.567)", "$1,234.57"],
      ["=USDOLLAR(-1234.567)", "($1,234.57)"],
      ["=DOLLAR(1234.567,)", "¥1,235"],
    ]));
  it("reads its text back as the number", () =>
    expectAll([
      ["=VALUE(DOLLAR(-1234.5,2))", -1234.5],
      ["=DOLLAR(1234.5)*1", 1235],
    ]));
});

/** What `formula` answers in B1 beside `value` in A1. */
const answerBeside = (value: number, formula: string): CellValue =>
  cellAt(new SpreadsheetEngine().calculate({ name: "S", data: [[{ v: value }, { v: formula }]] } satisfies SheetData).data, 0, 1);

/** USDOLLAR's text with the yen sign for the dollar sign and a minus for the parentheses. */
const asYen = (dollars: string | SpreadsheetError): string | SpreadsheetError =>
  typeof dollars !== "string" ? dollars : dollars.startsWith("(") ? `¥-${dollars.slice(2, -1)}` : `¥${dollars.slice(1)}`;

/** What the sheet shows for a written text: the text, or #VALUE! for the only error these write. */
const shown = (written: string | SpreadsheetError): string => (typeof written === "string" ? written : VALUE_TEXT);

/** A value huge, ordinary or tiny, of either sign. */
const generatedValue = (random: Random): number => {
  const exponent = random() < TINY_SHARE ? TINY_EXPONENT : Math.floor(random() * (2 * LARGEST_EXPONENT + 1)) - LARGEST_EXPONENT;
  return (random() < 0.5 ? -1 : 1) * (1 + random() * 9) * 10 ** exponent;
};

const generatedDecimals = (random: Random): number => {
  const whole = LOWEST_DECIMALS + Math.floor(random() * (HIGHEST_DECIMALS - LOWEST_DECIMALS + 1));
  return random() < 0.5 ? whole : whole + random();
};

describe("generated values: DOLLAR is USDOLLAR in yen", () => {
  const seed = Number(process.env.DOLLAR_YEN_SEED ?? Date.now());
  const random = seededRandom(seed);

  it(`with and without decimals (seed ${seed})`, () => {
    Array.from({ length: GENERATED }).forEach(() => {
      const [value, decimals] = [generatedValue(random), generatedDecimals(random)];
      const label = `${value} ${decimals} seed ${seed}`;
      assert.equal(yenText(value, decimals), asYen(dollarText(value, decimals)), `yenText ${label}`);
      assert.equal(answerBeside(value, `=DOLLAR(A1,${decimals})`), shown(yenText(value, decimals)), `DOLLAR ${label}`);
      assert.equal(answerBeside(value, `=USDOLLAR(A1,${decimals})`), shown(dollarText(value, decimals)), `USDOLLAR ${label}`);
      assert.equal(answerBeside(value, "=DOLLAR(A1)"), answerBeside(value, "=DOLLAR(A1,0)"), `DOLLAR default ${label}`);
      assert.equal(answerBeside(value, "=USDOLLAR(A1)"), answerBeside(value, "=USDOLLAR(A1,2)"), `USDOLLAR default ${label}`);
    });
  });
});
