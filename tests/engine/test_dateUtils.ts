// A JS Date as a serial (NOW and TODAY read the clock this way). The day is numbered as Excel numbers
// it, its fictitious 1900-02-29 included (serialCalendar.ts); the time of day is the fraction.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { dateToSerial, DAY_NAMES_FULL, DAY_NAMES_SHORT, MONTH_NAMES_FULL, MONTH_NAMES_SHORT } from "../../src/engine/date-utils.ts";
import { serialMoment } from "../../src/engine/serialCalendar.ts";

const utc = (year: number, month: number, day: number, hour = 0, minute = 0, second = 0) => new Date(Date.UTC(year, month - 1, day, hour, minute, second));

describe("dateToSerial", () => {
  it("numbers the first days of 1900 as Excel does", () => {
    assert.equal(dateToSerial(utc(1899, 12, 31)), 0);
    assert.equal(dateToSerial(utc(1900, 1, 1)), 1); // Excel: 1
    assert.equal(dateToSerial(utc(1900, 1, 2)), 2);
    assert.equal(dateToSerial(utc(1900, 2, 1)), 32);
    assert.equal(dateToSerial(utc(1900, 2, 28)), 59); // Excel: 59, then its 1900-02-29 is 60
  });

  it("agrees with Excel from March 1900 onward", () => {
    assert.equal(dateToSerial(utc(1900, 3, 1)), 61); // Excel: 61
    assert.equal(dateToSerial(utc(2000, 1, 1)), 36526); // Excel: 36526
    assert.equal(dateToSerial(utc(2026, 7, 22)), 46225);
  });

  it("represents a time of day as the fractional part", () => {
    assert.equal(dateToSerial(utc(1900, 1, 1, 12)), 1.5);
    assert.equal(dateToSerial(utc(1900, 1, 1, 6)), 1.25);
  });

  it("goes negative for dates before 1899-12-31", () => {
    assert.ok(dateToSerial(utc(1899, 12, 30)) < 0);
  });

  it("is NaN for an invalid date", () => assert.ok(Number.isNaN(dateToSerial(new Date(Number.NaN)))));
});

describe("dateToSerial / serialMoment round-trip", () => {
  const partsOf = (date: Date) => [
    date.getUTCFullYear(),
    date.getUTCMonth() + 1,
    date.getUTCDate(),
    date.getUTCHours(),
    date.getUTCMinutes(),
    date.getUTCSeconds(),
  ];
  const momentParts = (serial: number) => {
    const moment = serialMoment(serial);
    return [moment.year, moment.month, moment.day, moment.hour, moment.minute, moment.second];
  };

  it("round-trips days across month, year and leap boundaries, with a time of day", () => {
    const dates = [
      utc(1900, 1, 1),
      utc(1900, 2, 28),
      utc(1900, 3, 1),
      utc(1999, 12, 31),
      utc(2000, 2, 29),
      utc(2024, 2, 29),
      utc(2026, 7, 22, 13, 45, 30),
      utc(2100, 1, 1),
    ];
    dates.forEach((date) => assert.deepEqual(momentParts(dateToSerial(date)), partsOf(date), date.toISOString()));
  });
});

describe("name tables", () => {
  // These are indexed by `getMonth()` / `getDay()` directly, so a wrong length
  // or a shifted entry produces an off-by-one month or weekday with no error.
  it("has twelve months starting at January", () => {
    assert.equal(MONTH_NAMES_SHORT.length, 12);
    assert.equal(MONTH_NAMES_FULL.length, 12);
    assert.equal(MONTH_NAMES_SHORT[0], "Jan");
    assert.equal(MONTH_NAMES_FULL[0], "January");
    assert.equal(MONTH_NAMES_SHORT[11], "Dec");
    assert.equal(MONTH_NAMES_FULL[11], "December");
  });

  it("has seven days starting at Sunday, matching Date#getDay", () => {
    assert.equal(DAY_NAMES_SHORT.length, 7);
    assert.equal(DAY_NAMES_FULL.length, 7);
    assert.equal(DAY_NAMES_SHORT[0], "Sun");
    assert.equal(DAY_NAMES_FULL[0], "Sunday");
    assert.equal(DAY_NAMES_SHORT[6], "Sat");
  });

  it("keeps the short names as prefixes of the full names", () => {
    MONTH_NAMES_SHORT.forEach((short, index) =>
      assert.ok(MONTH_NAMES_FULL[index]?.startsWith(short), `${short} is not a prefix of ${String(MONTH_NAMES_FULL[index])}`),
    );
    DAY_NAMES_SHORT.forEach((short, index) =>
      assert.ok(DAY_NAMES_FULL[index]?.startsWith(short), `${short} is not a prefix of ${String(DAY_NAMES_FULL[index])}`),
    );
  });
});
