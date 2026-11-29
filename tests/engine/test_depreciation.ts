// SLN, SYD, DB, DDB, EFFECT and NOMINAL against the worked examples on Microsoft's pages, and the
// errors those pages give.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { decliningBalance, doubleDecliningBalance, effectiveRate, nominalRate, straightLine, sumOfYearsDigits } from "../../src/engine/depreciation.ts";
import { DIV_ZERO_ERROR, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue } from "./formulaAnswers.ts";

const cents = (value: unknown): string => (typeof value === "number" ? value.toFixed(2) : String(value));

describe("straightLine and sumOfYearsDigits", () => {
  it("answer Microsoft's examples", () => {
    assert.equal(straightLine(30000, 7500, 10), 2250);
    assert.equal(cents(sumOfYearsDigits(300000, 75000, 10, 1)), "40909.09");
    assert.equal(cents(sumOfYearsDigits(300000, 75000, 10, 10)), "4090.91");
  });

  it("answer the errors: no life divides by zero, a period outside 1…life is #NUM!", () => {
    assert.equal(straightLine(1, 1, 0), DIV_ZERO_ERROR);
    assert.equal(sumOfYearsDigits(1, 0, 10, 0), NUM_ERROR);
    assert.equal(sumOfYearsDigits(1, 0, 10, 11), NUM_ERROR);
    assert.equal(sumOfYearsDigits(1, 0, 0, 1), NUM_ERROR);
  });
});

describe("decliningBalance", () => {
  it("answers Microsoft's example, a first year of 7 months running into a seventh period", () => {
    const periods = [1, 2, 3, 4, 5, 6, 7].map((period) => cents(decliningBalance(1000000, 100000, 6, period, 7)));
    assert.deepEqual(periods, ["186083.33", "259639.42", "176814.44", "120410.64", "81999.64", "55841.76", "15845.10"]);
  });

  it("stops at life with a full first year, and checks its arguments", () => {
    assert.equal(cents(decliningBalance(1000, 100, 10, 1)), "206.00");
    assert.equal(decliningBalance(1000, 100, 10, 11), NUM_ERROR);
    assert.equal(decliningBalance(1000, 100, 10, 0), NUM_ERROR);
    assert.equal(decliningBalance(1000, 100, 10, 1, 13), NUM_ERROR);
    assert.equal(decliningBalance(-1, 100, 10, 1), NUM_ERROR);
    assert.equal(decliningBalance(0, 0, 10, 1), DIV_ZERO_ERROR);
  });
});

describe("doubleDecliningBalance", () => {
  it("answers Microsoft's examples", () => {
    const answers = [
      doubleDecliningBalance(2400, 300, 3650, 1),
      doubleDecliningBalance(2400, 300, 120, 1, 2),
      doubleDecliningBalance(2400, 300, 10, 1, 2),
      doubleDecliningBalance(2400, 300, 10, 1, 1.5),
      doubleDecliningBalance(2400, 300, 10, 10),
    ].map(cents);
    assert.deepEqual(answers, ["1.32", "40.00", "480.00", "360.00", "22.12"]);
  });

  it("never takes the book value below salvage, and checks its arguments", () => {
    assert.equal(doubleDecliningBalance(1000, 900, 5, 2), 0);
    assert.equal(doubleDecliningBalance(1000, 100, 5, 6), NUM_ERROR);
    assert.equal(doubleDecliningBalance(1000, 100, 5, 0), NUM_ERROR);
    assert.equal(doubleDecliningBalance(1000, 100, 5, 1, 0), NUM_ERROR);
    assert.equal(doubleDecliningBalance(0, 0, 10, 1), NUM_ERROR);
    assert.equal(doubleDecliningBalance(1000, 0, 10, 1), 200);
  });

  it("reads a period inside the first as the first", () => {
    assert.equal(doubleDecliningBalance(2400, 300, 10, 0.5), doubleDecliningBalance(2400, 300, 10, 1));
  });
});

describe("effectiveRate and nominalRate", () => {
  it("answer Microsoft's examples and undo each other", () => {
    assert.equal(effectiveRate(0.0525, 4).toString().slice(0, 9), "0.0535426");
    assert.equal(nominalRate(0.053543, 4).toString().slice(0, 7), "0.05250");
    assert.ok(Math.abs(Number(nominalRate(Number(effectiveRate(0.08, 12)), 12)) - 0.08) < 1e-12);
  });

  it("truncate npery and answer #NUM! for a rate at or below 0 or npery below 1", () => {
    assert.equal(effectiveRate(0.1, 12.9), effectiveRate(0.1, 12));
    assert.equal(effectiveRate(0, 4), NUM_ERROR);
    assert.equal(nominalRate(0.1, 0.5), NUM_ERROR);
  });
});

describe("through the engine", () => {
  it("read numbers, an argument left out as its default and one written empty as 0, an error and text", () => {
    assert.equal(formulaValue("=SLN(30000,7500,10)"), 2250);
    assert.equal(formulaValue("=DB(1000,100,10,1)"), 206);
    assert.equal(formulaValue("=DB(1000,100,10,1,0)"), "#NUM!");
    assert.equal(formulaValue("=DB(1000,100,10,,7)"), "#NUM!");
    assert.equal(formulaValue("=SLN(1000,,10)"), 100);
    assert.equal(formulaValue('=SLN("x",1,1)'), "#VALUE!");
    assert.equal(formulaValue("=DDB(1/0,1,1,1)"), "#DIV/0!");
  });
});
