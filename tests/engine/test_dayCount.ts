// DAYS360 and YEARFRAC against Microsoft's worked examples and the day-count rules. The generated
// check takes spans inside one year, where actual/actual is the days over that year's length and
// the order of the dates does not matter. Rerun a failure with DAYCOUNT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { days360, yearFraction } from "../../src/engine/dayCount.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";
import { serialOf } from "./dateSerials.ts";

describe("days360", () => {
  it("answers Microsoft's examples", () => {
    assert.equal(days360(serialOf(2011, 1, 30), serialOf(2011, 2, 1), false), 1);
    assert.equal(days360(serialOf(2011, 1, 1), serialOf(2011, 12, 31), false), 360);
  });

  it("US method: a start on a month's last day is the 30th; an end on the 31st is the 30th only after a start on the 30th", () => {
    assert.equal(days360(serialOf(2011, 2, 28), serialOf(2011, 3, 31), false), 30);
    assert.equal(days360(serialOf(2011, 1, 15), serialOf(2011, 3, 31), false), 76);
    assert.equal(days360(serialOf(2011, 1, 30), serialOf(2011, 3, 31), false), 60);
  });

  it("European method: a 31st is the 30th at either end", () => {
    assert.equal(days360(serialOf(2011, 1, 31), serialOf(2011, 3, 31), true), 60);
    assert.equal(days360(serialOf(2011, 1, 15), serialOf(2011, 3, 31), true), 75);
  });

  it("is negative when the end comes first", () => {
    assert.equal(days360(serialOf(2011, 12, 31), serialOf(2011, 1, 1), false), -359);
  });
});

describe("yearFraction", () => {
  const start = serialOf(2012, 1, 1);
  const end = serialOf(2012, 7, 30);
  const fractionOf = (basis: number): number => {
    const fraction = yearFraction(start, end, basis);
    assert.ok(typeof fraction === "number", `basis ${basis}`);
    return fraction;
  };

  it("answers Microsoft's examples", () => {
    assert.equal(fractionOf(0).toFixed(8), "0.58055556");
    assert.equal(fractionOf(1).toFixed(8), "0.57650273");
    assert.equal(fractionOf(3).toFixed(8), "0.57808219");
  });

  it("divides actual days by 360 for basis 2, and counts 30/360 European for basis 4", () => {
    assert.equal(yearFraction(start, end, 2), 211 / 360);
    assert.equal(yearFraction(serialOf(2011, 1, 31), serialOf(2011, 3, 31), 4), 60 / 360);
  });

  it("basis 0 takes Excel's rules in order: the 31st, the 30th before a 31st, then February ends", () => {
    assert.equal(yearFraction(serialOf(2011, 2, 28), serialOf(2012, 2, 29), 0), 1);
    assert.equal(yearFraction(serialOf(2011, 2, 28), serialOf(2011, 3, 31), 0), 31 / 360);
    assert.equal(yearFraction(serialOf(2011, 1, 31), serialOf(2011, 3, 31), 0), 60 / 360);
    assert.equal(yearFraction(serialOf(2011, 1, 30), serialOf(2011, 3, 31), 0), 60 / 360);
    assert.equal(yearFraction(serialOf(2011, 1, 15), serialOf(2011, 3, 31), 0), 76 / 360);
  });

  it("basis 1 divides a span over a year by the average year it touches", () => {
    assert.equal(yearFraction(serialOf(2000, 1, 1), serialOf(2003, 6, 1), 1), (serialOf(2003, 6, 1) - serialOf(2000, 1, 1)) / 365.25);
    assert.equal(yearFraction(serialOf(2011, 3, 1), serialOf(2012, 3, 1), 1), 366 / 366);
  });

  it("is 0 for the same day, truncates the basis, and is #NUM! for another basis or a negative date", () => {
    assert.equal(yearFraction(start, start, 1), 0);
    assert.equal(yearFraction(start, end, 3.9), yearFraction(start, end, 3));
    assert.equal(yearFraction(start, end, -0.5), yearFraction(start, end, 0));
    assert.equal(yearFraction(start, end, 5), NUM_ERROR);
    assert.equal(yearFraction(start, end, -1), NUM_ERROR);
    assert.equal(yearFraction(-1, end, 0), NUM_ERROR);
    assert.equal(yearFraction(2958466, 2958466, 0), NUM_ERROR);
    assert.equal(yearFraction(2958465.5, 2958465, 1), 0);
  });
});

describe("DAYS360 and YEARFRAC through the engine", () => {
  it("read dates as the other date functions do", () => {
    assert.equal(formulaValue("=DAYS360(DATE(2020,1,1),DATE(2020,2,1),FALSE)"), 30);
    assert.equal(formulaValue('=DAYS360("2011/1/30","2011/2/1")'), 1);
    assert.equal(formulaValue("=YEARFRAC(DATE(2020,1,1),DATE(2021,1,1))"), 1);
  });

  it("answer #VALUE! for text that is no date, and an argument's error", () => {
    assert.equal(formulaValue('=YEARFRAC("x",1)'), "#VALUE!");
    assert.equal(formulaValue("=DAYS360(1/0,1)"), "#DIV/0!");
    assert.equal(formulaValue("=DAYS360(2958466,2958466)"), "#NUM!");
    assert.equal(formulaValue("=DAYS360(-1,1)"), "#NUM!");
    assert.equal(formulaValue("=YEARFRAC(1,2,NA())"), "#N/A");
  });
});

const GENERATED_CASES = 500;
const baseSeed = Number(process.env["DAYCOUNT_SEED"] ?? Date.now() % 1_000_000);

describe(`yearFraction over generated spans inside one year (seed ${baseSeed})`, () => {
  it("is the days over the year's length for basis 1, either way round", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const year = 1901 + Math.floor(random() * 8000);
      const yearLength = serialOf(year + 1, 1, 1) - serialOf(year, 1, 1);
      const first = serialOf(year, 1, 1) + Math.floor(random() * yearLength);
      const second = serialOf(year, 1, 1) + Math.floor(random() * yearLength);
      const expected = Math.abs(second - first) / yearLength;
      assert.equal(yearFraction(first, second, 1), expected, `seed ${baseSeed}: ${first} → ${second}`);
      assert.equal(yearFraction(second, first, 1), expected, `seed ${baseSeed}: ${second} → ${first}`);
    });
  });
});
