// WEEKNUM and ISOWEEKNUM as Microsoft documents them. The generated checks walk day by day from a
// random date and test the definitions themselves: WEEKNUM moves on only on the week's first day
// and starts again at 1 on 1 January; an ISO week moves on only on a Monday, and a Thursday's ISO
// week is its day of the year counted in sevens. Rerun a failure with WEEK_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isoWeekNumberOf, weekdayOf, weekNumberOf } from "../../src/engine/date-calendar.ts";
import { dateToSerial, serialToDate } from "../../src/engine/date-utils.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const serialOf = (year: number, month: number, day: number): number => dateToSerial(new Date(Date.UTC(year, month - 1, day)));

describe("weekNumberOf", () => {
  it("counts weeks from the one holding 1 January, starting on the type's day", () => {
    assert.equal(weekNumberOf(serialOf(2020, 1, 1)), 1);
    assert.equal(weekNumberOf(serialOf(2020, 1, 4)), 1);
    assert.equal(weekNumberOf(serialOf(2020, 1, 5)), 2);
    assert.equal(weekNumberOf(serialOf(2020, 1, 5), 2), 1);
    assert.equal(weekNumberOf(serialOf(2020, 1, 6), 2), 2);
    assert.equal(weekNumberOf(serialOf(2020, 12, 31)), 53);
    assert.equal(weekNumberOf(serialOf(2020, 3, 10)), 11);
  });

  it("is the ISO week for type 21", () => {
    assert.equal(weekNumberOf(serialOf(2021, 1, 1), 21), 53);
  });

  it("is #NUM! for another type or a serial outside Excel's dates", () => {
    assert.equal(weekNumberOf(serialOf(2020, 1, 1), 3), NUM_ERROR);
    assert.equal(weekNumberOf(serialOf(2020, 1, 1), 18), NUM_ERROR);
    assert.equal(weekNumberOf(-1), NUM_ERROR);
  });
});

describe("isoWeekNumberOf", () => {
  it("puts a week in the year its Thursday is in", () => {
    assert.equal(isoWeekNumberOf(serialOf(2021, 1, 1)), 53);
    assert.equal(isoWeekNumberOf(serialOf(2021, 1, 4)), 1);
    assert.equal(isoWeekNumberOf(serialOf(2024, 12, 30)), 1);
    assert.equal(isoWeekNumberOf(serialOf(2026, 1, 1)), 1);
    assert.equal(isoWeekNumberOf(serialOf(2015, 12, 31)), 53);
  });

  it("is #NUM! for a serial outside Excel's dates", () => {
    assert.equal(isoWeekNumberOf(-1), NUM_ERROR);
    assert.equal(isoWeekNumberOf(serialOf(9999, 12, 31) + 1), NUM_ERROR);
  });

  it("takes a time on Excel's last date", () => {
    assert.equal(isoWeekNumberOf(serialOf(9999, 12, 31) + 0.5), 52);
    assert.equal(weekNumberOf(serialOf(9999, 12, 31) + 0.5), 53);
    assert.equal(weekdayOf(serialOf(9999, 12, 31) + 0.5), 6);
  });
});

describe("WEEKNUM and ISOWEEKNUM through the engine", () => {
  it("read a date as the other date functions do", () => {
    assert.equal(formulaValue("=WEEKNUM(DATE(2020,1,5),2)"), 1);
    assert.equal(formulaValue('=WEEKNUM("2020-03-10")'), 11);
    assert.equal(formulaValue("=ISOWEEKNUM(DATE(2021,1,1))"), 53);
    assert.equal(formulaValue('=WEEKNUM("x")'), "#VALUE!");
    assert.equal(formulaValue("=ISOWEEKNUM(1/0)"), "#DIV/0!");
  });
});

const WALKS = 40;
const DAYS_WALKED = 400;
const FIRST_SERIAL = serialOf(1901, 1, 1);
const SERIAL_SPAN = serialOf(9990, 1, 1) - FIRST_SERIAL;
const MONDAY_IN_WEEKDAY_TYPE_2 = 1;
const THURSDAY_IN_WEEKDAY_TYPE_2 = 4;
const DAYS_PER_WEEK = 7;
const START_DAY_BY_TYPE: Readonly<Record<number, number>> = { 1: 1, 2: 2, 11: 2, 12: 3, 13: 4, 14: 5, 15: 6, 16: 7, 17: 1 };
const baseSeed = Number(process.env.WEEK_SEED ?? Date.now() % 1_000_000);

const isJanuary1 = (serial: number): boolean => serialToDate(serial).getUTCMonth() === 0 && serialToDate(serial).getUTCDate() === 1;

describe(`week numbers over generated days (seed ${baseSeed})`, () => {
  it("WEEKNUM moves on only on the week's first day, and starts again on 1 January", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: WALKS }).forEach(() => {
      const start = FIRST_SERIAL + Math.floor(random() * SERIAL_SPAN);
      const type = Number(Object.keys(START_DAY_BY_TYPE)[Math.floor(random() * Object.keys(START_DAY_BY_TYPE).length)]);
      Array.from({ length: DAYS_WALKED }, (_, offset) => start + offset).forEach((serial) => {
        const expected = isJanuary1(serial + 1) ? 1 : Number(weekNumberOf(serial, type)) + (weekdayOf(serial + 1, 1) === START_DAY_BY_TYPE[type] ? 1 : 0);
        assert.equal(weekNumberOf(serial + 1, type), expected, `seed ${baseSeed}: serial ${serial + 1}, type ${type}`);
      });
    });
  });

  it("an ISO week moves on only on a Monday, and a Thursday's is its day of the year in sevens", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: WALKS }).forEach(() => {
      const start = FIRST_SERIAL + Math.floor(random() * SERIAL_SPAN);
      Array.from({ length: DAYS_WALKED }, (_, offset) => start + offset).forEach((serial) => {
        const weekday = weekdayOf(serial, 2);
        if (weekday !== MONDAY_IN_WEEKDAY_TYPE_2) assert.equal(isoWeekNumberOf(serial), isoWeekNumberOf(serial - 1), `seed ${baseSeed}: serial ${serial}`);
        if (weekday !== THURSDAY_IN_WEEKDAY_TYPE_2) return;
        const dayOfYear = serial - serialOf(serialToDate(serial).getUTCFullYear(), 1, 1);
        assert.equal(isoWeekNumberOf(serial), Math.floor(dayOfYear / DAYS_PER_WEEK) + 1, `seed ${baseSeed}: Thursday ${serial}`);
      });
    });
  });
});
