// VALUE reads numeric text as a cell does (#315): commas only between groups of three digits, one
// `$` at the start, a `%` at the end. It used to strip every `$` and `,`, so VALUE("1,2,3") was 123.
// The generated check: a number written with grouping and a currency sign reads back as itself.
// Rerun with VALUESEP_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseValueText } from "../../src/engine/functions/text.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";
import { groupThousands } from "../../src/engine/digitGrouping.ts";

const VALUE_ERROR_TEXT = "#VALUE!";

describe("VALUE separators and currency", () => {
  it("reads grouping in threes, a leading currency sign, a sign on either side of it, and a trailing %", () => {
    assert.equal(parseValueText("1,234,567.5"), 1234567.5);
    assert.equal(parseValueText("$1,234"), 1234);
    assert.equal(parseValueText("-$5"), -5);
    assert.equal(parseValueText("$-5"), -5);
    assert.equal(parseValueText("1,234%"), 12.34);
    assert.equal(parseValueText(" 12 "), 12);
    assert.equal(parseValueText("1,234e3"), 1234000);
    assert.equal(parseValueText("1,234.5e2"), 123450);
  });

  it("is #VALUE! for a comma out of place or a currency sign anywhere but the start", () => {
    ["1,2,3", "1,23", "12,", ",123", "1$234.50", "1,234.50$", "5$"].forEach((text) => assert.equal(String(parseValueText(text)), VALUE_ERROR_TEXT, text));
  });

  it("keeps the accounting brackets, with the currency sign inside or before them", () => {
    assert.equal(parseValueText("(1,234.50)"), -1234.5);
    assert.equal(parseValueText("($1,234.50)"), -1234.5);
    assert.equal(parseValueText("$(1,234.50)"), -1234.5);
    ["($-5)", "$($5)", "(1,2,3)"].forEach((text) => assert.equal(String(parseValueText(text)), VALUE_ERROR_TEXT, text));
  });

  it("through the engine, and still reads a date or a time", () => {
    assert.equal(formulaValue('=VALUE("1,2,3")'), VALUE_ERROR_TEXT);
    assert.equal(formulaValue('=VALUE("$1,000")'), 1000);
    assert.equal(formulaValue('=VALUE("16:48:00")'), 0.7);
  });
});

const baseSeed = Number(process.env["VALUESEP_SEED"] ?? Date.now() % 1_000_000);

describe(`grouped amounts (seed ${baseSeed})`, () => {
  it("read back as the number written", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 500 }).forEach(() => {
      const whole = Math.floor(random() * 10 ** Math.floor(1 + random() * 9));
      const cents = Math.floor(random() * 100);
      const negative = random() < 0.3;
      const text = `${negative ? "-" : ""}${random() < 0.5 ? "$" : ""}${groupThousands(String(whole))}.${String(cents).padStart(2, "0")}`;
      const expected = (negative ? -1 : 1) * Number(`${whole}.${String(cents).padStart(2, "0")}`);
      assert.equal(parseValueText(text), expected, `seed ${baseSeed}: ${text}`);
    });
  });
});
