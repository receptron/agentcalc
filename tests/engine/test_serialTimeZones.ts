// A serial's date and time do not depend on the machine's time zone (#312): the old conversion added
// the time on the local clock, so on a day the zone moves to or from summer time it was an hour off
// (=HOUR(DATE(2024,3,10)+TIME(12,0,0)) was 11 in New York). The generated check runs in zones with
// summer time, from 1900-03-01 on, where a serial counts real days from 1899-12-30. Rerun with
// SERIALTZ_SEED=<seed>.

import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { serialMoment } from "../../src/engine/serialCalendar.ts";
import { LAST_SERIAL } from "../../src/engine/date-calendar.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const ZONES = ["America/New_York", "Europe/London", "Australia/Sydney", "Asia/Tokyo"];
const zoneBefore = process.env["TZ"];
const MS_PER_DAY = 86_400_000;
const BASE = Date.UTC(1899, 11, 30);
const MARCH_1_1900 = 61;

/** The instant a serial stands for, its time rounded to the second, worked out in UTC only. */
const instantOf = (serial: number): number => BASE + Math.floor(serial) * MS_PER_DAY + Math.round((serial - Math.floor(serial)) * 86_400) * 1000;

/** A serial's moment as the instant it stands for in UTC. */
const instantOfMoment = (serial: number): number => {
  const moment = serialMoment(serial);
  return Date.UTC(moment.year, moment.month - 1, moment.day, moment.hour, moment.minute, moment.second);
};

afterEach(() => {
  if (zoneBefore === undefined) delete process.env["TZ"];
  else process.env["TZ"] = zoneBefore;
});

describe("a day the zone changes to summer time", () => {
  it("keeps the hour", () => {
    process.env["TZ"] = "America/New_York";
    assert.equal(formulaValue("=HOUR(DATE(2024,3,10)+TIME(12,0,0))"), 12);
    assert.equal(formulaValue('=TEXT(DATE(2024,11,3)+TIME(9,30,0),"hh:mm")'), "09:30");
  });

  it("keeps the hour in Tokyo's summer time of 1948", () => {
    process.env["TZ"] = "Asia/Tokyo";
    assert.equal(new Date(instantOfMoment(17787.681357205147)).toISOString(), "1948-09-11T16:21:09.000Z");
  });
});

const baseSeed = Number(process.env["SERIALTZ_SEED"] ?? Date.now() % 1_000_000);

describe(`serials in zones with summer time (seed ${baseSeed})`, () => {
  it("stand for the same instant as in UTC", () => {
    const random = seededRandom(baseSeed);
    ZONES.forEach((zone) => {
      process.env["TZ"] = zone;
      Array.from({ length: 2000 }).forEach(() => {
        const serial = MARCH_1_1900 + random() * (LAST_SERIAL - MARCH_1_1900);
        assert.equal(instantOfMoment(serial), instantOf(serial), `seed ${baseSeed}: ${zone} ${serial}`);
      });
    });
  });
});
