// The digit count of ROUND, ROUNDUP, ROUNDDOWN and TRUNC is truncated toward zero, ROUND's after
// snapping a near whole number; Excel's answers are from formulon's recorded Mac Excel 365 cases.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { snappedToWhole, snappedWhole, truncatedDigits } from "../../src/engine/digitCount.ts";
import { expectAll, formulaValue } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const SEED = Number(process.env["DIGIT_COUNT_SEED"] ?? Date.now());
const GENERATED_CASES = 400;
const DIGIT_SPAN = 30;
const VALUE_SPAN = 2000;

describe("digit counts", () => {
  it("truncate toward zero", () => {
    assert.equal(truncatedDigits(1.9), 1);
    assert.equal(truncatedDigits(1.9999999), 1);
    assert.equal(truncatedDigits(-1.9), -1);
    assert.equal(truncatedDigits(2), 2);
    assert.equal(truncatedDigits(0.5), 0);
  });

  it("snap within 2^-22 of a whole number for ROUND only", () => {
    assert.equal(snappedWhole(1.9999999), 2);
    assert.equal(snappedWhole(-1.9999999), -2);
    assert.equal(snappedWhole(2.0000001), 2);
    assert.equal(snappedWhole(1.9), 1);
    assert.equal(snappedWhole(1.999), 1);
  });

  it("leave a value outside the tolerance as it is", () => {
    assert.equal(snappedToWhole(1.5), 1.5);
    assert.equal(snappedToWhole(1 - 2 ** -21), 1 - 2 ** -21);
    assert.equal(snappedToWhole(1 - 2 ** -23), 1);
    assert.equal(snappedToWhole(0), 0);
  });

  it("carry NaN and the infinities through unchanged", () => {
    assert.ok(Number.isNaN(snappedWhole(Number.NaN)));
    assert.equal(truncatedDigits(Number.POSITIVE_INFINITY), Number.POSITIVE_INFINITY);
    assert.equal(snappedWhole(Number.NEGATIVE_INFINITY), Number.NEGATIVE_INFINITY);
  });
});

describe("ROUND, ROUNDUP, ROUNDDOWN and TRUNC with a fractional digit count", () => {
  it("answer as Excel recorded", () =>
    expectAll([
      ["=ROUND(1.23456,1.9999999)", 1.23],
      ["=ROUNDUP(1.23456,1.9999999)", 1.3],
      ["=ROUNDDOWN(1.23456,1.9999999)", 1.2],
      ["=TRUNC(1.23456,1.9999999)", 1.2],
    ]));

  it("round to the truncated count", () =>
    expectAll([
      ["=ROUND(2.567,1.9)", 2.6],
      ["=ROUNDUP(2.561,1.9)", 2.6],
      ["=ROUNDDOWN(2.567,1.9)", 2.5],
      ["=TRUNC(2.567,1.9)", 2.5],
      ["=ROUND(1234.5,-1.9)", 1230],
      ["=ROUND(2.567,-0.5)", 3],
      ["=ROUND(2.567,0.9)", 3],
    ]));

  it("keep whole counts and errors as they were", () => {
    expectAll([
      ["=ROUND(3.14159,2)", 3.14],
      ["=ROUND(1234.5,-2)", 1200],
      ["=TRUNC(5.99)", 5],
    ]);
    assert.equal(formulaValue('=ROUND(1,"x")'), "#VALUE!");
    assert.equal(formulaValue("=TRUNC(1,1/0)"), "#DIV/0!");
  });
});

describe("a fractional count answers as its whole count does (generated)", () => {
  it(`agrees for every function, seed ${SEED}`, () => {
    const random = seededRandom(SEED);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const fn = pick(random, ["ROUND", "ROUNDUP", "ROUNDDOWN", "TRUNC"]);
      const value = ((random() - 0.5) * VALUE_SPAN).toFixed(Math.floor(random() * 9));
      const digits = (random() - 0.5) * DIGIT_SPAN;
      const whole = fn === "ROUND" ? snappedWhole(digits) : truncatedDigits(digits);
      const written = `=${fn}(${value},${digits})`;
      assert.equal(formulaValue(written), formulaValue(`=${fn}(${value},${whole})`), `${written} (seed ${SEED})`);
    });
  });
});
