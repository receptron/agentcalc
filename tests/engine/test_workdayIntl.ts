// NETWORKDAYS.INTL and WORKDAY.INTL with a chosen weekend (Microsoft's pages). The generated checks:
// with Saturday and Sunday the .INTL forms answer what NETWORKDAYS and WORKDAY do, and for any
// weekend the count over a span equals the days walked one by one. Rerun with INTL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { addWorkdays, countWorkdays, SATURDAY_AND_SUNDAY, type Weekend } from "../../src/engine/date-calendar.ts";
import { NETWORKDAYS_WEEKEND_ERROR, weekendOf as weekendAnswering, WORKDAY_WEEKEND_ERROR } from "../../src/engine/weekendArgument.ts";
import { dateToSerial } from "../../src/engine/date-utils.ts";
import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const serialOf = (year: number, month: number, day: number): number => dateToSerial(new Date(Date.UTC(year, month - 1, day)));
const weekendOf = (value: CellValue): Weekend | SpreadsheetError => weekendAnswering(value, WORKDAY_WEEKEND_ERROR);
const days = (weekend: Weekend | unknown): number[] => (weekend instanceof Set ? [...weekend].map(Number).toSorted() : []);

describe("weekendOf", () => {
  it("reads a weekend number: pairs 1–7 from Saturday-Sunday, single days 11–17 from Sunday", () => {
    assert.deepEqual(days(weekendOf(1)), [0, 6]);
    assert.deepEqual(days(weekendOf(2)), [0, 1]);
    assert.deepEqual(days(weekendOf(7)), [5, 6]);
    assert.deepEqual(days(weekendOf(11)), [0]);
    assert.deepEqual(days(weekendOf(17)), [6]);
  });

  it("reads seven 0s and 1s from Monday, 1 for a day off", () => {
    assert.deepEqual(days(weekendOf("0000011")), [0, 6]);
    assert.deepEqual(days(weekendOf("1000000")), [1]);
    assert.deepEqual(days(weekendOf("0000000")), []);
  });

  it("truncates a weekend number, as Excel records NETWORKDAYS.INTL(…,1.9999999) reading weekend 1", () => {
    assert.deepEqual(days(weekendOf(1.5)), days(weekendOf(1)));
    assert.deepEqual(days(weekendOf(11.9999999)), days(weekendOf(11)));
  });

  it("is the default for a blank, #NUM! for another number, #VALUE! for a bad mask", () => {
    assert.equal(weekendOf(""), SATURDAY_AND_SUNDAY);
    assert.equal(weekendOf(8), NUM_ERROR);
    assert.equal(weekendOf(0.5), NUM_ERROR);
    assert.equal(weekendOf("000011"), VALUE_ERROR);
    assert.equal(weekendOf("0000012"), VALUE_ERROR);
    assert.equal(days(weekendOf("1111111")).length, 7);
  });

  it("answers its function's error for an error as the weekend, whatever the error", () => {
    [NA_ERROR, DIV_ZERO_ERROR, VALUE_ERROR].forEach((error) => {
      assert.equal(weekendAnswering(error, WORKDAY_WEEKEND_ERROR), NUM_ERROR);
      assert.equal(weekendAnswering(error, NETWORKDAYS_WEEKEND_ERROR), VALUE_ERROR);
    });
    assert.equal(formulaValue("=WORKDAY.INTL(DATE(2024,1,15),5,NA())"), "#NUM!");
    assert.equal(formulaValue("=NETWORKDAYS.INTL(DATE(2024,1,1),DATE(2024,1,12),NA(),{45292,45293})"), "#VALUE!");
  });
});

describe("NETWORKDAYS.INTL and WORKDAY.INTL", () => {
  it("count and walk over the chosen weekend", () => {
    assert.equal(formulaValue('=NETWORKDAYS.INTL(DATE(2020,1,1),DATE(2020,1,5),"0000011")'), 3);
    assert.equal(formulaValue("=NETWORKDAYS.INTL(DATE(2020,1,1),DATE(2020,1,31),7)"), 22);
    assert.equal(formulaValue("=NETWORKDAYS.INTL(DATE(2020,1,1),DATE(2020,1,31),11)"), 27);
    assert.equal(formulaValue("=NETWORKDAYS.INTL(DATE(2020,1,1),DATE(2020,1,31),11,DATE(2020,1,6))"), 26);
    assert.equal(formulaValue('=WORKDAY.INTL(DATE(2020,1,1),1,"0000011")'), "01/02/2020");
    assert.equal(formulaValue("=WORKDAY.INTL(DATE(2020,1,2),1,7)"), "01/05/2020");
  });

  it("treat every day off as Microsoft documents: NETWORKDAYS.INTL counts 0, WORKDAY.INTL is #VALUE!", () => {
    assert.equal(formulaValue('=NETWORKDAYS.INTL(DATE(2006,1,1),DATE(2006,1,31),"1111111")'), 0);
    assert.equal(formulaValue('=WORKDAY.INTL(DATE(2020,1,1),1,"1111111")'), "#VALUE!");
  });

  it("are #NUM! for a holiday outside Excel's dates when walking", () => {
    assert.equal(formulaValue("=WORKDAY.INTL(DATE(2020,1,1),1,1,2958466)"), "#NUM!");
    assert.equal(formulaValue("=WORKDAY(DATE(2020,1,1),1,-1)"), "#NUM!");
  });

  it("answer the weekend's error and an argument's", () => {
    assert.equal(formulaValue("=NETWORKDAYS.INTL(DATE(2020,1,1),DATE(2020,1,5),8)"), "#NUM!");
    assert.equal(formulaValue("=WORKDAY.INTL(1/0,1)"), "#DIV/0!");
  });
});

const CASES = 300;
const SPAN_LIMIT = 120;
const FIRST = serialOf(1901, 1, 1);
const RANGE = serialOf(9990, 1, 1) - FIRST;
const baseSeed = Number(process.env.INTL_SEED ?? Date.now() % 1_000_000);

function randomWeekend(random: () => number): Weekend {
  const mask = Array.from({ length: 7 }, () => (random() < 0.3 ? "1" : "0")).join("");
  const weekend = weekendOf(mask === "1111111" ? "0000011" : mask);
  return weekend instanceof Set ? weekend : SATURDAY_AND_SUNDAY;
}

describe(`workdays over generated spans (seed ${baseSeed})`, () => {
  it("the .INTL forms with the default weekend answer as NETWORKDAYS and WORKDAY", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const start = FIRST + Math.floor(random() * RANGE);
      const end = start + Math.floor(random() * SPAN_LIMIT * 2 - SPAN_LIMIT);
      const step = Math.floor(random() * SPAN_LIMIT * 2 - SPAN_LIMIT);
      assert.equal(formulaValue(`=NETWORKDAYS.INTL(${start},${end})`), formulaValue(`=NETWORKDAYS(${start},${end})`), `seed ${baseSeed}`);
      assert.equal(formulaValue(`=WORKDAY.INTL(${start},${step},1)`), formulaValue(`=WORKDAY(${start},${step})`), `seed ${baseSeed}`);
    });
  });

  it("the count equals the working days walked one by one, and WORKDAY lands on a working day that many on", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: CASES }).forEach(() => {
      const weekend = randomWeekend(random);
      const start = FIRST + Math.floor(random() * RANGE);
      const end = start + Math.floor(random() * SPAN_LIMIT);
      const walked = Array.from({ length: end - start + 1 }, (_, offset) => start + offset).filter((day) => !weekend.has((day + 6) % 7)).length;
      assert.equal(countWorkdays(start, end, [], weekend), walked, `seed ${baseSeed}: ${start}..${end} off ${days(weekend)}`);
      const landed = addWorkdays(start, walked, [], weekend);
      // Zero working days on is the start itself; otherwise the days after the start up to the landing hold that many.
      const counted = walked === 0 ? landed === start : typeof landed === "number" && countWorkdays(start + 1, landed, [], weekend) === walked;
      assert.ok(counted, `seed ${baseSeed}: walk ${walked} from ${start} landed on ${String(landed)}`);
    });
  });
});
