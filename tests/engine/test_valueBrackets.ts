// VALUE reads an accounting negative in brackets (#311). The generated check: a bracketed text is the
// negative of the text inside, when that is an unsigned number. Rerun with VALUEBRACKETS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseValueText } from "../../src/engine/functions/text.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

describe("VALUE with brackets", () => {
  it("reads the number inside as negative, currency, separators and percent included", () => {
    assert.equal(parseValueText("(12)"), -12);
    assert.equal(parseValueText("(1,234.5)"), -1234.5);
    assert.equal(parseValueText("($5)"), -5);
    assert.equal(parseValueText("$(5)"), -5);
    assert.equal(parseValueText("(5%)"), -0.05);
    assert.equal(parseValueText(" ( 12 ) "), -12);
    assert.equal(formulaValue('=VALUE("(1,234.50)")'), -1234.5);
  });

  it("is #VALUE! for a signed or empty inside, nested or unclosed brackets", () => {
    ["(-5)", "(+5)", "()", "((5))", "(12", "12)", "(a)"].forEach((text) => assert.equal(formulaValue(`=VALUE("${text}")`), "#VALUE!", text));
  });

  it("leaves numbers without brackets as they were", () => {
    assert.equal(parseValueText("-12"), -12);
    assert.equal(parseValueText("$1,000"), 1000);
    assert.equal(parseValueText("12%"), 0.12);
  });
});

const baseSeed = Number(process.env["VALUEBRACKETS_SEED"] ?? Date.now() % 1_000_000);

describe(`generated brackets (seed ${baseSeed})`, () => {
  it("are the negative of the unsigned number inside", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 1000 }).forEach(() => {
      const amount = Math.round(random() * 1e6) / 100;
      const written = random() < 0.5 ? amount.toLocaleString("en-US") : String(amount);
      const currency = random() < 0.5 ? "$" : "";
      assert.equal(parseValueText(`(${currency}${written})`), -Number(written.replaceAll(",", "")), `seed ${baseSeed}: ${written}`);
    });
  });
});
