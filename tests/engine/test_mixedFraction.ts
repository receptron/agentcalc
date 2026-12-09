// A mixed fraction written as text (`1 1/2`), as Excel's VALUE and arithmetic read it. Generated cases
// rerun with MIXED_FRACTION_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mixedFractionValue } from "../../src/engine/mixedFraction.ts";
import { seededRandom } from "./seededRandom.ts";

const SEED = Number(process.env["MIXED_FRACTION_SEED"] ?? Date.now() % 100000);
const CASES = 2000;
const LARGEST_PART = 32767;
const DIGITS_ONLY = /^\d+$/;
const readDigits = (text: string): number | null => (DIGITS_ONLY.test(text) ? Number(text) : null);
const readGroups = (text: string): number | null => readDigits(text.replace(/,/g, ""));
const value = (text: string): number | null => mixedFractionValue(text, readGroups);

describe("mixedFractionValue", () => {
  it("reads a whole number, spaces and a fraction", () => {
    assert.equal(value("1 1/2"), 1.5);
    assert.equal(value("0 1/2"), 0.5);
    assert.equal(value("1 100/1"), 101);
    assert.equal(value("1 12/345"), 1 + 12 / 345);
    assert.equal(value("1,000 1/2"), 1000.5);
    assert.equal(value("99999999999999 1/2"), 99999999999999.5);
    assert.equal(value("1   3/4"), 1.75);
  });

  it("takes parts of up to five digits and at most 32767", () => {
    assert.equal(value("1 00001/2"), 1.5);
    assert.equal(value("1 32767/32767"), 2);
    ["1 000001/2", "1 1/000002", "1 32768/1", "1 1/32768"].forEach((text) => assert.equal(value(text), null, text));
  });

  it("applies a sign before the whole number to the sum", () => {
    assert.equal(value("-1 1/2"), -1.5);
    assert.equal(value("+1 1/2"), 1.5);
  });

  it("is null for a zero denominator, a missing part, other separators or a whole number the reader refuses", () => {
    [
      "1 0/0",
      "1 1/0",
      "1/2",
      "1 /2",
      "1 1/",
      "1 1/2 ",
      " 1 1/2",
      "1\t1/2",
      "1.5 1/2",
      "1 1.5/2",
      "1 -1/2",
      "- 1 1/2",
      "1 1/2%",
      "a 1/2",
      "",
      "1 1/2/3",
    ].forEach((text) => assert.equal(value(text), null, text));
    assert.equal(mixedFractionValue("1,2 1/2", readDigits), null);
  });

  it(`agrees with the parts' arithmetic for generated fractions (seed ${SEED})`, () => {
    const random = seededRandom(SEED);
    const part = (limit: number): number => Math.floor(random() * limit);
    Array.from({ length: CASES }).forEach(() => {
      const [whole, numerator, denominator] = [part(1e6), part(LARGEST_PART + 1), part(LARGEST_PART) + 1];
      const text = `${whole} ${numerator}/${denominator}`;
      assert.equal(value(text), whole + numerator / denominator, text);
      assert.equal(value(`-${text}`), -(whole + numerator / denominator), text);
      assert.equal(value(`${whole} ${numerator + LARGEST_PART + 1}/${denominator}`), null, text);
    });
  });
});
