// A holidays argument that is one value and a logical answers #VALUE!, however the logical is produced:
// Excel records `=WORKDAY(1,5,TRUE)` and a cell holding TRUE so. Within a range or an array it is no holiday.
// The generated check writes random one-value holidays; rerun one seed with HOLIDAY_LOGICAL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { refusesHolidayValue } from "../../src/engine/holidayArgument.ts";
import { answerBeside, formulaValue } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

describe("refusesHolidayValue", () => {
  it("refuses a logical", () => {
    assert.equal(refusesHolidayValue(true), true);
    assert.equal(refusesHolidayValue(false), true);
  });

  it("takes anything else", () => {
    [0, 45000, "", "2025-01-01", "TRUE", null, undefined, Number.NaN].forEach((value) => assert.equal(refusesHolidayValue(value), false, String(value)));
  });
});

describe("a computed logical as holidays", () => {
  it("answers #VALUE! in each function", () => {
    assert.equal(formulaValue("=WORKDAY(1,5,IF(TRUE,TRUE,FALSE))"), "#VALUE!");
    assert.equal(formulaValue("=NETWORKDAYS(1,30,NOT(FALSE))"), "#VALUE!");
    assert.equal(formulaValue("=WORKDAY.INTL(1,5,1,IF(TRUE,FALSE,TRUE))"), "#VALUE!");
    assert.equal(formulaValue("=NETWORKDAYS.INTL(1,30,1,NOT(TRUE))"), "#VALUE!");
  });

  it("answers an earlier argument's error first", () => {
    assert.equal(formulaValue("=WORKDAY(NA(),5,NOT(FALSE))"), "#N/A");
  });

  it("leaves the recorded and the other holidays as they were", () => {
    assert.equal(formulaValue("=WORKDAY(1,5,TRUE)"), "#VALUE!");
    assert.equal(answerBeside([1], "=WORKDAY(1,5,A1:A1)"), formulaValue("=WORKDAY(1,5)"));
    assert.equal(formulaValue("=WORKDAY(1,5,{TRUE})"), formulaValue("=WORKDAY(1,5)"));
    assert.equal(formulaValue("=WORKDAY(1,5,IF(TRUE,{TRUE},1))"), formulaValue("=WORKDAY(1,5)"));
    assert.equal(formulaValue("=WORKDAY(1,5,IF(TRUE,9))"), formulaValue("=WORKDAY(1,5,9)"));
    assert.equal(formulaValue("=WORKDAY(1,5,NA())"), "#N/A");
  });
});

const baseSeed = Number(process.env["HOLIDAY_LOGICAL_SEED"] ?? Date.now() % 1_000_000);
const GENERATED_CASES = 120;
const LOGICAL_SHARE = 0.5;
const FUNCTIONS = ["WORKDAY(10,7,", "NETWORKDAYS(10,40,", "WORKDAY.INTL(10,7,1,", "NETWORKDAYS.INTL(10,40,1,"];
const LOGICALS = ["IF(TRUE,TRUE,FALSE)", "NOT(FALSE)", "AND(TRUE)", "1=1", "ISNUMBER(1)"];
const VALUES = ["IF(TRUE,12)", "N(12)", "11+1", "MAX(12,3)"];

describe(`generated one-value holidays (seed ${baseSeed})`, () => {
  it("refuse a logical and read any other value as a date", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const call = pick(random, FUNCTIONS);
      const logical = random() < LOGICAL_SHARE;
      const holiday = pick(random, logical ? LOGICALS : VALUES);
      const expected = logical ? "#VALUE!" : formulaValue(`=${call}12)`);
      assert.equal(formulaValue(`=${call}${holiday})`), expected, `seed ${baseSeed}: =${call}${holiday})`);
    });
  });
});
