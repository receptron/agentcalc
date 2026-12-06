// DATEDIF's per-unit elapsed-time math. Each unit has its own boundary handling
// — complete years/months back off when the day-of-month has not been reached,
// MD is Excel's day remainder (negative when the start's day outruns the month
// before the end's), YD wraps into the end's year — and a wrong branch returns a
// plausible number rather than an error. Every date counts as its whole day.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeDatedif } from "../../src/engine/datedif.ts";
import { serialFromCivil } from "../../src/engine/serialCalendar.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue } from "./formulaAnswers.ts";

const serial = serialFromCivil;
const diff = (start: [number, number, number], end: [number, number, number], unit: string) => computeDatedif(serial(...start), serial(...end), unit);

describe("computeDatedif — Y (complete years)", () => {
  it("counts whole years between the same month and day", () => {
    assert.equal(diff([2020, 6, 15], [2023, 6, 15], "Y"), 3);
  });

  // The end has not yet reached the start's month/day in its year, so the last
  // year is incomplete.
  it("backs off a year when the anniversary has not been reached", () => {
    assert.equal(diff([2020, 6, 15], [2023, 6, 14], "Y"), 2);
    assert.equal(diff([2020, 6, 15], [2023, 5, 20], "Y"), 2);
  });

  it("counts the year once the anniversary is reached exactly", () => {
    assert.equal(diff([2020, 2, 29], [2024, 2, 29], "Y"), 4, "leap day to leap day");
  });
});

describe("computeDatedif — M (complete months)", () => {
  it("counts whole months", () => {
    assert.equal(diff([2023, 1, 10], [2023, 4, 10], "M"), 3);
    assert.equal(diff([2020, 1, 1], [2023, 1, 1], "M"), 36);
  });

  it("backs off a month when the day-of-month has not been reached", () => {
    assert.equal(diff([2023, 1, 15], [2023, 4, 10], "M"), 2);
  });
});

describe("computeDatedif — D (calendar days)", () => {
  it("counts the days between two dates", () => {
    assert.equal(diff([2023, 1, 1], [2023, 1, 31], "D"), 30);
    assert.equal(diff([2023, 1, 1], [2024, 1, 1], "D"), 365);
    assert.equal(diff([2024, 1, 1], [2025, 1, 1], "D"), 366, "leap year");
  });
});

describe("computeDatedif — MD (day-of-month diff, months ignored)", () => {
  it("subtracts the days directly when the end day is later", () => {
    assert.equal(diff([2023, 1, 10], [2023, 3, 25], "MD"), 15);
  });

  // Multi-month spans still measure the day remainder correctly: Jan 15 → Mar 10
  // has one complete month (to Feb 15), leaving 23 days to Mar 10.
  it("measures the day remainder across several months", () => {
    assert.equal(diff([2023, 1, 15], [2023, 3, 10], "MD"), 23);
  });

  // Excel's own rule, which Microsoft's page warns about: the end's day minus the start's, plus the
  // days of the month before the end's when that is negative (formulon's Mac 365 recordings).
  it("goes negative when the start's day outruns the month before the end's, as Excel does", () => {
    assert.equal(diff([2023, 1, 30], [2023, 3, 1], "MD"), -1, "1 - 30 + 28");
    assert.equal(diff([2024, 1, 30], [2024, 3, 1], "MD"), 0, "1 - 30 + 29");
    assert.equal(diff([1901, 1, 31], [1901, 3, 1], "MD"), -2);
    assert.equal(diff([1900, 1, 31], [1900, 3, 1], "MD"), -1, "Excel's February 1900 has 29 days");
    assert.equal(diff([2023, 12, 31], [2024, 1, 1], "MD"), 1, "the month before January is December");
  });

  it("ignores the time-of-day of a datetime serial", () => {
    const start = serial(2023, 1, 10);
    const end = serial(2023, 3, 25);
    assert.equal(computeDatedif(start, end + 0.75, "MD"), 15, "end at 18:00");
    assert.equal(computeDatedif(start + 0.75, end + 0.25, "MD"), 15, "start and end times both ignored");
  });
});

describe("computeDatedif — whole days, each date's time dropped", () => {
  it("drops a time however near the next day", () => {
    assert.equal(computeDatedif(0.9999999, 10, "D"), 10);
    assert.equal(computeDatedif(serial(2025, 1, 1) + 0.9999999, serial(2025, 1, 3), "D"), 2);
    assert.equal(computeDatedif(serial(2024, 1, 31) + 0.9999999, serial(2024, 2, 29), "M"), 0);
  });

  it("drops the times before ordering and counting", () => {
    const [nine, ten] = [serial(2025, 1, 9), serial(2025, 1, 10)];
    assert.equal(computeDatedif(ten + 20.5 / 24, ten + 16.5 / 24, "D"), 0, "later time on the same day");
    assert.equal(computeDatedif(nine + 23 / 24, ten + 1 / 24, "D"), 1);
    assert.equal(computeDatedif(ten + 20.5 / 24, ten + 16.5 / 24, "YD"), 0);
  });

  it("is #NUM! for a date outside Excel's dates", () => {
    assert.equal(computeDatedif(-50, 50, "D"), NUM_ERROR);
    assert.equal(computeDatedif(1, Number.NaN, "D"), NUM_ERROR);
  });
});

describe("DATEDIF's unit", () => {
  it("is the answer when it is an error, after the dates' errors", () => {
    assert.equal(formulaValue("=DATEDIF(DATE(2020,3,15),DATE(2024,7,1),NA())"), formulaValue("=NA()"));
    assert.equal(formulaValue("=DATEDIF(DATE(2024,1,1),DATE(2024,12,31),1/0)"), formulaValue("=1/0"));
    assert.equal(formulaValue("=DATEDIF(1/0,1,NA())"), formulaValue("=1/0"));
  });
});

describe("computeDatedif — YM (month diff, years ignored)", () => {
  it("counts months within the year", () => {
    assert.equal(diff([2020, 1, 10], [2023, 4, 10], "YM"), 3);
  });

  // Ignoring years can leave the month difference negative; it wraps into 0..11.
  it("wraps a negative month difference into the 0..11 range", () => {
    assert.equal(diff([2020, 11, 10], [2023, 2, 10], "YM"), 3);
  });

  it("backs off when the day has not been reached, then wraps", () => {
    assert.equal(diff([2020, 11, 20], [2023, 2, 10], "YM"), 2);
  });
});

describe("computeDatedif — YD (day diff, years ignored)", () => {
  it("counts days within the same year window", () => {
    assert.equal(diff([2023, 1, 1], [2023, 3, 1], "YD"), 59, "Jan + Feb 2023");
  });

  // Moving the start into the end's year would put it after the end, so it
  // steps back a year and counts across the boundary.
  it("crosses the year boundary when the start falls later in the end's year", () => {
    assert.equal(diff([2020, 12, 20], [2023, 1, 5], "YD"), 16, "Dec 20 to Jan 5");
  });
});

describe("computeDatedif — errors", () => {
  it("returns #NUM! when start is after end", () => {
    assert.equal(diff([2023, 6, 15], [2023, 6, 10], "D"), NUM_ERROR);
  });

  it("returns #NUM! for an unknown unit", () => {
    assert.equal(diff([2020, 1, 1], [2023, 1, 1], "Q"), NUM_ERROR);
    assert.equal(diff([2020, 1, 1], [2023, 1, 1], ""), NUM_ERROR);
  });

  it("matches the unit case-insensitively", () => {
    assert.equal(diff([2020, 1, 1], [2023, 1, 1], "y"), 3);
    assert.equal(diff([2023, 1, 1], [2023, 1, 31], "d"), 30);
  });

  it("returns 0 for identical dates in every unit", () => {
    for (const unit of ["Y", "M", "D", "MD", "YM", "YD"]) {
      assert.equal(diff([2023, 6, 15], [2023, 6, 15], unit), 0, `unit ${unit}`);
    }
  });
});
