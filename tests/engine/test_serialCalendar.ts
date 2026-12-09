// Serials follow Excel's 1900 date system: serial 1 is 1900-01-01, 60 is its fictitious 1900-02-29,
// 61 is 1900-03-01, and 0 is "1900-01-00". The real-calendar expectations come from Date.UTC, not
// from the module. Generated checks: rerun one seed with SERIALCAL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  civilFromSerial,
  dayCountCivil,
  daysInMonth,
  excelDaysInMonth,
  isExcelCalendarDay,
  serialFromCivil,
  serialMoment,
  weekdayOfSerial,
} from "../../src/engine/serialCalendar.ts";
import { LAST_SERIAL } from "../../src/engine/date-calendar.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const MS_PER_DAY = 86_400_000;
const REAL_EPOCH = Date.UTC(1899, 11, 30);
const MARCH_1_1900 = 61;
const PHANTOM = 60;
const FIRST_CHECKED = -800;
const LAST_CHECKED = 4000;
const GENERATED = 20000;

/** The real day `count` days after 1899-12-30, as [year, month, day]. */
const realDay = (count: number): [number, number, number] => {
  const date = new Date(REAL_EPOCH + count * MS_PER_DAY);
  return [date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()];
};
const triple = ({ year, month, day }: { year: number; month: number; day: number }): [number, number, number] => [year, month, day];
const serialsBetween = (first: number, last: number): number[] => Array.from({ length: last - first + 1 }, (_, index) => first + index);

describe("civilFromSerial and serialFromCivil around 1900-03-01", () => {
  it("place Excel's days", () => {
    assert.deepEqual(triple(civilFromSerial(0)), [1900, 1, 0]);
    assert.deepEqual(triple(civilFromSerial(1)), [1900, 1, 1]);
    assert.deepEqual(triple(civilFromSerial(59)), [1900, 2, 28]);
    assert.deepEqual(triple(civilFromSerial(PHANTOM)), [1900, 2, 29]);
    assert.deepEqual(triple(civilFromSerial(MARCH_1_1900)), [1900, 3, 1]);
    assert.deepEqual(
      [serialFromCivil(1900, 1, 1), serialFromCivil(1900, 2, 28), serialFromCivil(1900, 2, 29), serialFromCivil(1900, 3, 1)],
      [1, 59, PHANTOM, MARCH_1_1900],
    );
  });

  it("serial 0 is 1899-12-31 to the day counts", () => assert.deepEqual(triple(dayCountCivil(0)), [1899, 12, 31]));

  it("from 61 on, a serial is the real day counted from 1899-12-30; from 1 to 59, the day after", () => {
    serialsBetween(MARCH_1_1900, LAST_CHECKED).forEach((serial) => assert.deepEqual(triple(civilFromSerial(serial)), realDay(serial), `serial ${serial}`));
    serialsBetween(1, PHANTOM - 1).forEach((serial) => assert.deepEqual(triple(civilFromSerial(serial)), realDay(serial + 1), `serial ${serial}`));
  });

  it("round-trip every serial, both ways", () => {
    serialsBetween(FIRST_CHECKED, LAST_CHECKED).forEach((serial) => {
      const day = dayCountCivil(serial);
      assert.equal(serialFromCivil(day.year, day.month, day.day), serial, `serial ${serial}`);
      const label = civilFromSerial(serial);
      assert.equal(serialFromCivil(label.year, label.month, label.day), serial, `label of ${serial}`);
    });
  });

  it("step one serial per real day, but two from 1900-02-28 to 1900-03-01", () => {
    serialsBetween(FIRST_CHECKED, LAST_CHECKED).forEach((count) => {
      const [year, month, day] = realDay(count);
      const [nextYear, nextMonth, nextDay] = realDay(count + 1);
      const step = serialFromCivil(nextYear, nextMonth, nextDay) - serialFromCivil(year, month, day);
      assert.equal(step, year === 1900 && month === 2 && day === 28 ? 2 : 1, `${year}-${month}-${day}`);
    });
  });

  it("roll a month into the years and a day into the months, counting 1900-02-29", () => {
    assert.equal(serialFromCivil(1900, 3, 0), PHANTOM);
    assert.equal(serialFromCivil(1900, 1, 60), PHANTOM);
    assert.equal(serialFromCivil(1900, 1, 0), 0);
    assert.equal(serialFromCivil(1900, 14, 1), serialFromCivil(1901, 2, 1));
    assert.equal(serialFromCivil(1901, 0, 1), serialFromCivil(1900, 12, 1));
    assert.equal(serialFromCivil(1901, -11, 1), serialFromCivil(1900, 1, 1));
  });

  it("answer NaN for a part that is not a number", () => {
    assert.ok(Number.isNaN(serialFromCivil(Number.NaN, 1, 1)));
    assert.ok(Number.isNaN(serialFromCivil(1900, Number.NaN, 1)));
    assert.ok(Number.isNaN(serialFromCivil(1900, 1, Number.NaN)));
  });
});

const baseSeed = Number(process.env["SERIALCAL_SEED"] ?? Date.now() % 1_000_000);

/** The serial the real calendar gave a written date before Excel's numbering: days from 1899-12-30. */
const realSerialOf = (year: number, month: number, day: number): number => (Date.UTC(year, month - 1, day) - REAL_EPOCH) / MS_PER_DAY;

describe(`serialFromCivil over generated dates (seed ${baseSeed})`, () => {
  it("agrees with the real calendar from 1900-03-01, and is one lower before", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED }).forEach(() => {
      const [year, month, day] = [1900 + Math.floor(random() * 8100), 1 + Math.floor(random() * 12), 1 + Math.floor(random() * 28)];
      const real = realSerialOf(year, month, day);
      assert.equal(serialFromCivil(year, month, day), real < MARCH_1_1900 ? real - 1 : real, `seed ${baseSeed}: ${year}-${month}-${day}`);
    });
  });

  it("round-trips a serial with its time of day through serialMoment", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: GENERATED }).forEach(() => {
      const serial = Math.floor(random() * LAST_SERIAL) + Math.floor(random() * 86_400) / 86_400;
      const moment = serialMoment(serial);
      const back = serialFromCivil(moment.year, moment.month, moment.day) + (moment.hour * 3600 + moment.minute * 60 + moment.second) / 86_400;
      assert.ok(Math.abs(back - serial) < 1e-9, `seed ${baseSeed}: ${serial}`);
    });
  });
});

describe("month lengths and days of Excel's calendar", () => {
  it("give February 1900 29 days on Excel's calendar and 28 on the Gregorian", () => {
    assert.equal(excelDaysInMonth(1900, 2), 29);
    assert.equal(daysInMonth(1900, 2), 28);
    assert.equal(excelDaysInMonth(2000, 2), 29);
    assert.equal(excelDaysInMonth(1901, 2), 28);
    assert.equal(daysInMonth(2024, 12), 31);
  });

  it("accept 1900-02-29 and refuse a day no month has", () => {
    assert.ok(isExcelCalendarDay(1900, 2, 29));
    assert.ok(isExcelCalendarDay(2024, 2, 29));
    [
      [1901, 2, 29],
      [1900, 2, 30],
      [1900, 4, 31],
      [1900, 0, 1],
      [1900, 13, 1],
      [1900, 1, 0],
      [Number.NaN, 1, 1],
    ].forEach(([year = 0, month = 0, day = 0]) => assert.ok(!isExcelCalendarDay(year, month, day), `${year}-${month}-${day}`));
  });
});

describe("weekdayOfSerial and serialMoment", () => {
  it("count the weekday off the serial: serial 1 a Sunday, 60 a Wednesday, the real weekday from 61", () => {
    assert.deepEqual([weekdayOfSerial(0), weekdayOfSerial(1), weekdayOfSerial(PHANTOM), weekdayOfSerial(MARCH_1_1900)], [6, 0, 3, 4]);
    serialsBetween(MARCH_1_1900, LAST_CHECKED).forEach((serial) =>
      assert.equal(weekdayOfSerial(serial), new Date(REAL_EPOCH + serial * MS_PER_DAY).getUTCDay()),
    );
    assert.equal(weekdayOfSerial(-1), 5);
  });

  it("round the time to the second, rolling into the next day", () => {
    assert.deepEqual(serialMoment(1 + 59.6 / 86_400), { year: 1900, month: 1, day: 1, weekday: 0, hour: 0, minute: 1, second: 0 });
    assert.deepEqual(serialMoment(59.9999999), { year: 1900, month: 2, day: 29, weekday: 3, hour: 0, minute: 0, second: 0 });
    assert.deepEqual(serialMoment(0.75), { year: 1900, month: 1, day: 0, weekday: 6, hour: 18, minute: 0, second: 0 });
  });
});

describe("date functions before 1900-03-01, as Excel answers them", () => {
  it("build and read Excel's days", () => {
    assert.deepEqual(["=DATE(1900,1,1)", "=DATE(1900,2,28)", "=DATE(1900,2,29)", "=DATE(1900,3,1)"].map(formulaValue), [1, 59, PHANTOM, MARCH_1_1900]);
    assert.deepEqual(["=YEAR(60)", "=MONTH(60)", "=DAY(60)", "=DAY(0)"].map(formulaValue), [1900, 2, 29, 0]);
    assert.deepEqual(['=DATEVALUE("1900-02-29")', '="1900-01-01"+0', '=TEXT(60,"yyyy-mm-dd dddd")'].map(formulaValue), [PHANTOM, 1, "1900-02-29 Wednesday"]);
  });

  it("count 1900-02-29 as a day, and step months on the Gregorian calendar", () => {
    assert.deepEqual(
      ["=DAYS(DATE(1900,3,1),DATE(1900,2,28))", "=DATE(1900,3,1)-DATE(1900,1,1)", "=EOMONTH(DATE(1900,2,1),0)", "=EDATE(DATE(1900,1,31),1)"].map(formulaValue),
      [2, 60, 59, 59],
    );
    assert.deepEqual(["=DAYS360(59,60)", "=DAYS360(60,61)", "=DAYS360(0,5)", "=EOMONTH(0,-1)"].map(formulaValue), [1, 1, 5, "#NUM!"]);
  });
});
