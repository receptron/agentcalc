// Number text a cell would not take but VALUE and arithmetic read: a percent before the number, and
// euro, yen and US$ amounts, and comma groups. The generated checks: an amount in any of these currencies
// reads as the amount, a leading percent as a trailing one; a comma group of three digits or more reads,
// after a first group of zeros it does not. Rerun with AMOUNT_TEXT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { amountTextValue } from "../../src/engine/amountText.ts";
import { parseValueText } from "../../src/engine/functions/text.ts";
import { parseNumericString } from "../../src/engine/numericCoercion.ts";
import { errorCodeOf } from "../../src/engine/index.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const PERCENT = 100;
const CASES = 1000;

const plain = (text: string, percents: number): number | null => {
  const value = /^[-+]?\d+(?:\.\d+)?$/.test(text.trim()) ? Number(text) : null;
  return value === null ? null : value / PERCENT ** percents;
};

describe("amountTextValue", () => {
  it("reads a percent before the number", () => {
    assert.equal(amountTextValue("%5", plain), 0.05);
    assert.equal(amountTextValue("%-5", plain), -0.05);
  });

  it("reads euros before or after, yen and US$ before, a sign outside the currency", () => {
    assert.equal(amountTextValue("€1234", plain), 1234);
    assert.equal(amountTextValue("23€", plain), 23);
    assert.equal(amountTextValue(" €100 ", plain), 100);
    assert.equal(amountTextValue("¥23.5", plain), 23.5);
    assert.equal(amountTextValue("-¥1234", plain), -1234);
    assert.equal(amountTextValue("¥-1234", plain), -1234);
    assert.equal(amountTextValue("US$1", plain), 1);
  });

  it("is null for two percents, a percent beside a currency, two signs, other dollars, or no number", () => {
    ["%5%", "%%5", "¥1%", "%¥1", "€5%", "-¥-5", "NT$1", "R$1", "23$", "¥", "€", "%", "", "€abc", "1¥", "$5"].forEach((text) =>
      assert.equal(amountTextValue(text, plain), null, text),
    );
  });
});

describe("VALUE and arithmetic", () => {
  it("read these forms, brackets and a percent after them included", () => {
    assert.equal(parseValueText("(%5)"), -0.05);
    assert.equal(parseValueText("(5)%"), -0.05);
    assert.equal(parseValueText("(¥1234)"), -1234);
    assert.equal(parseValueText("(US$1)"), -1);
    assert.equal(formulaValue('="€5"*2'), 10);
    assert.equal(formulaValue('=SIGN("100€")'), 1);
    assert.equal(parseValueText("$(5%)"), -0.05);
  });

  it("are #VALUE! for a sign or a currency clash in brackets", () => {
    ["(¥-5)", "(%-5)", "$(5)%", "(¥1)%", "(5%)%", "$(€23)", "$(¥123)", "$(US$1)", "$(%5)", "$($5)"].forEach((text) =>
      assert.equal(formulaValue(`=VALUE("${text}")`), "#VALUE!", text),
    );
  });

  it("read spaces between a sign and a plain or grouped number, and nothing else after the spaces", () => {
    assert.equal(parseValueText("- 5"), -5);
    assert.equal(parseValueText("+  1,234.5"), 1234.5);
    assert.equal(formulaValue('="- 5"+0'), -5);
    assert.equal(formulaValue('=VALUE("-　5")'), -5);
    ["- -5", "- $5", "- 5%", "-  ", "5 -", "-\t5"].forEach((text) => assert.equal(formulaValue(`=VALUE("${text}")`), "#VALUE!", text));
  });

  it("read a comma group of three digits or more, never a first group of zeros alone", () => {
    assert.equal(parseValueText("1,2345"), 12345);
    assert.equal(parseValueText("$12,3456.5"), 123456.5);
    assert.equal(formulaValue('="1,2345"+0'), 12345);
    assert.equal(formulaValue('=NUMBERVALUE("1，2345")'), 12345);
    assert.equal(parseValueText("043,472"), 43472);
    ["0,123", "00,123", "000,123", "-0,123", "1,23", "1,,234", ",123", "1,234,"].forEach((text) =>
      assert.equal(formulaValue(`=VALUE("${text}")`), "#VALUE!", text),
    );
  });

  it("leave a typed cell's reading as it was", () => {
    assert.equal(parseNumericString("0,123"), 123);
    assert.equal(parseNumericString("1,2345"), null);
    ["€5", "5€", "¥5", "US$5", "%5", "- 5"].forEach((text) => assert.equal(parseNumericString(text), null, text));
  });
});

const baseSeed = Number(process.env["AMOUNT_TEXT_SEED"] ?? Date.now() % 1_000_000);

describe(`generated amounts (seed ${baseSeed})`, () => {
  it("read as the amount, negative after a sign, a leading percent as a trailing one, and never beside a percent", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const amount = Math.round(random() * 1e6) / PERCENT;
      const written = random() < 0.5 ? amount.toLocaleString("en-US") : String(amount);
      const text = [`€${written}`, `${written}€`, `¥${written}`, `US$${written}`][Math.floor(random() * 4)] ?? "";
      assert.equal(parseValueText(text), amount, text);
      assert.equal(parseValueText(`-${text}`), -amount, text);
      assert.equal(parseValueText(`(${text})`), -amount, text);
      assert.equal(parseValueText(`%${written}`), parseValueText(`${written}%`), written);
      assert.equal(errorCodeOf(parseValueText(`${text}%`)), "#VALUE!", text);
    });
  });
});

describe(`generated comma groups (seed ${baseSeed})`, () => {
  it("read as their digits when each group after a comma has three or more, and never after a first group of zeros", () => {
    const random = seededRandom(baseSeed);
    const digits = (count: number): string => Array.from({ length: count }, () => String(Math.floor(random() * 10))).join("");
    Array.from({ length: CASES }).forEach(() => {
      const first = `${1 + Math.floor(random() * 9)}${digits(Math.floor(random() * 3))}`;
      // At most two groups of five keep the number within Excel's 15 significant digits.
      const groups = Array.from({ length: 1 + Math.floor(random() * 2) }, () => digits(3 + Math.floor(random() * 3)));
      const text = [first, ...groups].join(",");
      assert.equal(parseValueText(text), Number([first, ...groups].join("")), text);
      assert.equal(errorCodeOf(parseValueText(`${"0".repeat(1 + Math.floor(random() * 3))},${groups.join(",")}`)), "#VALUE!", text);
      assert.equal(parseNumericString(text), groups.every((group) => group.length === 3) ? Number(text.replace(/,/g, "")) : null, text);
    });
  });
});
