// ISO.TODATE and TZ.CONVERT (#1097): the ISO 8601 forms read and refused, the issue's pandas
// examples, the zone algorithm on made-up zones whose gaps and overlaps are known, independence
// from the machine's own zone, and generated checks against JavaScript's calendar.
// Rerun with TIME_ZONE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isoTimestampSerial } from "../../src/engine/isoTimestamp.ts";
import { convertedSerial, utcToWall, wallToUtc, type OffsetAt } from "../../src/engine/zoneConversion.ts";
import { zoneOffsetAt } from "../../src/engine/zoneOffsets.ts";
import { expectAll, formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const EPOCH_SERIAL = 25_569;
const serialOfUtc = (milliseconds: number): number => milliseconds / DAY + EPOCH_SERIAL;

describe("ISO.TODATE", () => {
  it("reads the forms APIs write, as the instant in UTC", () => {
    const noon = serialOfUtc(Date.UTC(2024, 2, 10, 12));
    [
      "2024-03-10T12:00:00Z",
      "2024-03-10T12:00Z",
      "2024-03-10t12:00:00z",
      "2024-03-10T21:00:00+09:00",
      "2024-03-10T08:00-0400",
      "2024-03-10T07:00:00-05",
      "2024-03-10 12:00:00",
    ].forEach((text) => assert.equal(isoTimestampSerial(text), noon, text));
    assert.equal(isoTimestampSerial("2024-01-10"), serialOfUtc(Date.UTC(2024, 0, 10)));
    assert.equal(isoTimestampSerial(" 2023-12-31T23:59:59.5Z "), serialOfUtc(Date.UTC(2023, 11, 31, 23, 59, 59, 500)));
    assert.equal(isoTimestampSerial("2023-12-31T23:59:59,5Z"), serialOfUtc(Date.UTC(2023, 11, 31, 23, 59, 59, 500)));
  });

  it("refuses a day the calendar lacks, a time or offset out of range, and other text", () => {
    [
      "2023-02-29",
      "2024-13-01",
      "2024-01-10T24:00Z",
      "2024-01-10T12:60Z",
      "2024-01-10T12:00:60Z",
      "2024-01-10T12:00+24:00",
      "2024-01-10T12:00+09:60",
      "2024-1-10",
      "24-01-10",
      "2024-01-10T12",
      "2024-01-10T12:00:00ZZ",
      "2024-01-10Z",
      "2024-01-10+09:00",
      "1899-12-30",
      "10000-01-01",
      "",
      "today",
    ].forEach((text) => assert.equal(isoTimestampSerial(text), null, text));
  });

  it("answers as a formula: a date-time shown in ISO order, #VALUE! for anything but timestamp text", () => {
    expectAll([
      ['=ISO.TODATE("2024-03-10T12:00:00Z")', "2024-03-10 12:00:00"],
      ['=ISO.TODATE("2024-03-10T21:00:00+09:00")', "2024-03-10 12:00:00"],
      ['=ISO.TODATE("2024-01-10T12:00:00")', "2024-01-10 12:00:00"],
      ['=24*(ISO.TODATE("2024-01-10T12:00:00Z")-DATE(2024,1,10))', 12],
      ['=ISO.TODATE("2024-02-30T00:00Z")', "#VALUE!"],
      ["=ISO.TODATE(45000)", "#VALUE!"],
      ['=ISO.TODATE("9999-12-31T23:59:59-01:00")', "#NUM!"],
      ['=ISO.TODATE("9999-12-31T23:59:59+01:00")', "9999-12-31 22:59:59"],
      ['=ROUND(24*ISO.TODATE("1900-01-01T00:00:00+01:00"),9)', 23],
      ["=ISO.TODATE(#N/A)", "#N/A"],
    ]);
    assert.deepEqual(spilledBeside("=ISO.TODATE(A1:A2)", [["2024-01-10T00:00Z"], ["nope"]]), [["2024-01-10 00:00:00"], ["#VALUE!"]]);
  });
});

describe("TZ.CONVERT", () => {
  it("answers the issue's pandas examples", () => {
    expectAll([
      ['=TZ.CONVERT(ISO.TODATE("2024-03-10T12:00:00Z"), "UTC", "America/New_York")', "2024-03-10 08:00:00"],
      ['=TZ.CONVERT(ISO.TODATE("2024-03-10T12:00:00Z"), "UTC", "Asia/Tokyo")', "2024-03-10 21:00:00"],
      ['=TZ.CONVERT(TZ.CONVERT(DATE(2024,3,10)+TIME(1,30,0), "America/New_York", "UTC") + 1/24, "UTC", "America/New_York")', "2024-03-10 03:30:00"],
    ]);
  });

  it("moves a skipped wall time forward by the gap and takes a repeated one's first instant", () => {
    expectAll([
      ['=TZ.CONVERT(DATE(2024,3,10)+TIME(2,30,0), "America/New_York", "UTC")', "2024-03-10 07:30:00"],
      ['=TZ.CONVERT(DATE(2024,11,3)+TIME(1,30,0), "America/New_York", "UTC")', "2024-11-03 05:30:00"],
      ['=TZ.CONVERT(DATE(2024,10,6)+TIME(2,15,0), "Australia/Lord_Howe", "UTC")', "2024-10-05 15:45:00"],
      ['=TZ.CONVERT(DATE(1990,10,28)+TIME(1,56,0), "Europe/London", "America/New_York")', "1990-10-27 20:56:00"],
      ['=TZ.CONVERT(DATE(2015,11,1)+TIME(1,5,0), "America/New_York", "UTC")', "2015-11-01 05:05:00"],
    ]);
  });

  it("reads zone names in any case and fixed offsets; an unknown zone or a non-number is #VALUE!, a moment outside 0 through 9999-12-31 #NUM!", () => {
    expectAll([
      ['=TZ.CONVERT(45000, "utc", "asia/tokyo")', "2023-03-15 09:00:00"],
      ['=TZ.CONVERT(45000, "UTC", "+05:30")', "2023-03-15 05:30:00"],
      ['=TZ.CONVERT(45000, "Mars/Olympus", "UTC")', "#VALUE!"],
      ['=TZ.CONVERT(45000, "UTC", "")', "#VALUE!"],
      ['=TZ.CONVERT(45000, 9, "UTC")', "#VALUE!"],
      ['=TZ.CONVERT("x", "UTC", "UTC")', "#VALUE!"],
      ['=TZ.CONVERT(0.1, "UTC", "America/New_York")', "#NUM!"],
      ['=TZ.CONVERT(-1, "UTC", "UTC")', "#NUM!"],
      ['=TZ.CONVERT(-0.01, "UTC", "Asia/Tokyo")', "#NUM!"],
      ['=TZ.CONVERT(DATE(9999,12,31)+0.9, "UTC", "Asia/Tokyo")', "#NUM!"],
      ['=TZ.CONVERT(DATE(9999,12,31)+0.9, "Asia/Tokyo", "UTC")', "9999-12-31 12:36:00"],
      ['=TZ.CONVERT(#DIV/0!, "UTC", "UTC")', "#DIV/0!"],
    ]);
  });

  it("keeps the milliseconds of an instant", () => {
    const tokyo = zoneOffsetAt("Asia/Tokyo");
    assert.ok(tokyo);
    assert.equal(tokyo(Date.UTC(2024, 0, 10, 12, 0, 0, 250)), 9 * HOUR);
    assert.equal(tokyo(Date.UTC(1960, 0, 10, 12, 0, 0, 750)), 9 * HOUR);
  });

  it("does not depend on the machine's own time zone", () => {
    const original = process.env["TZ"];
    const answers = ["Pacific/Kiritimati", "America/Adak", "UTC"].map((zone) => {
      process.env["TZ"] = zone;
      return [
        formulaValue('=TZ.CONVERT(ISO.TODATE("2024-03-10T06:59:59Z"), "UTC", "America/Chicago")'),
        formulaValue('=ISO.TODATE("2024-07-01T00:00:00-07:00")'),
      ];
    });
    process.env["TZ"] = original;
    answers.forEach((pair) => assert.deepEqual(pair, ["2024-03-10 00:59:59", "2024-07-01 07:00:00"]));
  });
});

/** A made-up zone: `base` ms ahead of UTC, `shifted` ahead from `change` (UTC ms) on. */
const steppedZone =
  (base: number, shifted: number, change: number): OffsetAt =>
  (utc) =>
    utc < change ? base : shifted;

describe("the wall-time rule on made-up zones", () => {
  const change = Date.UTC(2024, 0, 1, 12);
  const forward = steppedZone(-5 * HOUR, -4 * HOUR, change);
  const back = steppedZone(-4 * HOUR, -5 * HOUR, change);

  it("a time before or after a change has one instant", () => {
    [change - DAY, change - 2 * HOUR, change + 3 * HOUR].forEach((utc) => assert.equal(wallToUtc(utcToWall(utc, forward), forward), utc));
  });

  it("a skipped time moves forward by the gap; a repeated one is its first instant", () => {
    const skipped = change - 5 * HOUR + HOUR / 2;
    assert.equal(wallToUtc(skipped, forward), skipped + 5 * HOUR);
    const repeated = change - 4 * HOUR - HOUR / 2;
    assert.equal(wallToUtc(repeated, back), repeated + 4 * HOUR);
  });

  it("a zone with no offset maps a serial to itself", () => {
    assert.equal(
      convertedSerial(
        45000.25,
        () => 0,
        () => 0,
      ),
      45000.25,
    );
  });
});

const baseSeed = Number(process.env["TIME_ZONE_SEED"] ?? Date.now() % 1_000_000);
const GENERATED = 300;
const FIRST_YEAR = 1901;
const LAST_YEAR = 9998;
const ZONES = ["UTC", "America/New_York", "Europe/London", "Asia/Tokyo", "Australia/Lord_Howe", "America/St_Johns", "Asia/Kathmandu"];

const between = (random: Random, low: number, high: number): number => low + Math.floor(random() * (high - low + 1));
const twoDigits = (value: number): string => String(value).padStart(2, "0");

describe(`ISO timestamps and zones on generated values (seed ${baseSeed})`, () => {
  const random = seededRandom(baseSeed);

  it("an ISO timestamp is the instant JavaScript's calendar gives its parts", () => {
    Array.from({ length: GENERATED }).forEach(() => {
      const [year, month, day, hour, minute, second] = [
        between(random, FIRST_YEAR, LAST_YEAR),
        between(random, 1, 12),
        between(random, 1, 28),
        between(random, 0, 23),
        between(random, 0, 59),
        between(random, 0, 59),
      ];
      const offset = between(random, -12 * 4, 14 * 4) * 15;
      const sign = offset < 0 ? "-" : "+";
      const text = `${year}-${twoDigits(month)}-${twoDigits(day)}T${twoDigits(hour)}:${twoDigits(minute)}:${twoDigits(second)}${sign}${twoDigits(Math.floor(Math.abs(offset) / 60))}:${twoDigits(Math.abs(offset) % 60)}`;
      const utc = new Date(0);
      utc.setUTCFullYear(year, month - 1, day);
      utc.setUTCHours(hour, minute - offset, second, 0);
      const actual = isoTimestampSerial(text);
      assert.ok(actual !== null && Math.abs(actual - serialOfUtc(utc.getTime())) < 1e-9, `seed ${baseSeed}: ${text} gave ${actual}`);
    });
  });

  it("moving a time to another zone and back gives it again, away from clock changes", () => {
    Array.from({ length: GENERATED }).forEach(() => {
      const [from, to] = [pick(random, ZONES), pick(random, ZONES)];
      const [source, target] = [zoneOffsetAt(from), zoneOffsetAt(to)];
      assert.ok(source && target);
      const utc = Date.UTC(between(random, 1950, 2040), between(random, 0, 11), between(random, 1, 28), between(random, 0, 23), between(random, 0, 59));
      const wall = serialOfUtc(utcToWall(utc, source));
      const there = convertedSerial(wall, source, target);
      const back = convertedSerial(there, target, source);
      const steady = (offsetAt: OffsetAt): boolean => offsetAt(utc - DAY) === offsetAt(utc + DAY);
      if (steady(source) && steady(target)) assert.ok(Math.abs(back - wall) < 1e-9, `seed ${baseSeed}: ${from} → ${to} at ${new Date(utc).toISOString()}`);
      // Near a source change the wall time may also name an earlier instant, which TZ.CONVERT takes.
      if (steady(source))
        assert.ok(
          Math.abs((there - wall) * DAY - (target(utc) - source(utc))) < 1,
          `seed ${baseSeed}: offset difference ${from} → ${to} at ${new Date(utc).toISOString()}`,
        );
    });
  });
});
