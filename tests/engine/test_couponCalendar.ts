// A coupon date before 1900-01-01: the rule itself, Excel's recorded answers
// (tests/engine/fixtures/coupon-calendar-floor-excel.json), and generated schedules near 1900 checked
// through the engine against the unchanged coupon walk and day counts. Rerun with COUPON_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ACTUAL_ACTUAL, couponDays, couponPeriod, daysBeforeSettlement, daysBetween, daysToNextCoupon } from "../../src/engine/bondDayCount.ts";
import { actualCouponDayNumber, isBeforeCalendar, reportedCouponDate } from "../../src/engine/couponCalendar.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

describe("the calendar floor rule", () => {
  it("a serial below 1 is before the calendar", () => {
    [0, -1, -16, -199, 0.5, Number.NEGATIVE_INFINITY].forEach((serial) => assert.equal(isBeforeCalendar(serial), true, String(serial)));
    [1, 1.5, 59, 60, 61, 2958465, Number.POSITIVE_INFINITY, Number.NaN].forEach((serial) => assert.equal(isBeforeCalendar(serial), false, String(serial)));
  });

  it("COUPPCD reports a date before the calendar as 0 and keeps the others", () => {
    assert.deepEqual([-16, 0, -1, Number.NEGATIVE_INFINITY].map(reportedCouponDate), [0, 0, 0, 0]);
    assert.deepEqual([1, 60, 61, 45000].map(reportedCouponDate), [1, 60, 61, 45000]);
    assert.ok(Number.isNaN(reportedCouponDate(Number.NaN)));
  });

  it("actual/actual counts a date before the calendar one serial higher, from 1899-12-30", () => {
    assert.deepEqual([-16, -1, 0].map(actualCouponDayNumber), [-15, 0, 1]);
    assert.deepEqual([1, 59, 60, 61].map(actualCouponDayNumber), [1, 59, 60, 61]);
    assert.equal(actualCouponDayNumber(Number.NEGATIVE_INFINITY), Number.NEGATIVE_INFINITY);
  });
});

describe("a coupon date before 1900, against Excel's recorded answers", () => {
  recordedCases("coupon-calendar-floor-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

const baseSeed = Number(process.env["COUPON_SEED"] ?? Date.now() % 1_000_000);
const FREQUENCIES = [1, 2, 4];
const EARLY_SERIALS = 62;
const LATER_SERIALS = 800;
const LONGEST_DAYS = 900;
const BASES = 5;
const SCHEDULE_FUNCTIONS = ["COUPNUM", "PRICE", "YIELD", "DURATION", "MDURATION"];

interface Schedule {
  settlement: number;
  maturity: number;
  frequency: number;
  basis: number;
}

function scheduleNear1900(random: Random): Schedule {
  const settlement = Math.floor(random() * (random() < 0.5 ? EARLY_SERIALS : LATER_SERIALS));
  const maturity = settlement + 1 + Math.floor(random() * LONGEST_DAYS);
  return { settlement, maturity, frequency: pick(random, FREQUENCIES), basis: Math.floor(random() * BASES) };
}

const formulaOf = (name: string, { settlement, maturity, frequency, basis }: Schedule): string => {
  if (name === "PRICE") return `=PRICE(${settlement},${maturity},0.0575,0.065,100,${frequency},${basis})`;
  if (name === "YIELD") return `=YIELD(${settlement},${maturity},0.0575,95.04287,100,${frequency},${basis})`;
  if (name.endsWith("DURATION")) return `=${name}(${settlement},${maturity},0.08,0.09,${frequency},${basis})`;
  return `=${name}(${settlement},${maturity},${frequency},${basis})`;
};

/** What the engine's coupon functions must answer for a schedule starting before 1900. */
function assertBeforeCalendar(schedule: Schedule, label: string): void {
  const period = couponPeriod(schedule.settlement, schedule.maturity, schedule.frequency);
  assert.equal(formulaValue(formulaOf("COUPPCD", schedule)), 0, label);
  SCHEDULE_FUNCTIONS.forEach((name) => assert.equal(formulaValue(formulaOf(name, schedule)), "#NUM!", `${name} ${label}`));
  assert.equal(formulaValue(formulaOf("COUPDAYBS", schedule)), daysBetween(0, schedule.settlement, schedule.basis), label);
  const actualDays = period.next - period.previous - 1;
  const days = schedule.basis === ACTUAL_ACTUAL ? actualDays : couponDays(period, schedule.frequency, schedule.basis);
  assert.equal(formulaValue(formulaOf("COUPDAYS", schedule)), days, label);
}

/** What they answer for a schedule inside the calendar: the coupon walk's dates and day counts as they are. */
function assertInsideCalendar(schedule: Schedule, label: string): void {
  const period = couponPeriod(schedule.settlement, schedule.maturity, schedule.frequency);
  assert.equal(formulaValue(formulaOf("COUPPCD", schedule)), period.previous, label);
  assert.equal(formulaValue(formulaOf("COUPNUM", schedule)), period.count, label);
  assert.equal(formulaValue(formulaOf("COUPDAYBS", schedule)), daysBeforeSettlement(period, schedule.settlement, schedule.basis), label);
  assert.equal(formulaValue(formulaOf("COUPDAYS", schedule)), couponDays(period, schedule.frequency, schedule.basis), label);
}

describe(`generated schedules near 1900 (seed ${baseSeed})`, () => {
  it("a schedule starting before 1900 answers by the floor, the rest by the coupon walk, and COUPNCD and COUPDAYSNC never change", () => {
    const random = seededRandom(baseSeed);
    const seen = { before: 0, inside: 0 };
    Array.from({ length: 400 }).forEach(() => {
      const schedule = scheduleNear1900(random);
      const label = `seed ${baseSeed}: ${JSON.stringify(schedule)}`;
      const period = couponPeriod(schedule.settlement, schedule.maturity, schedule.frequency);
      const before = period.previous < 1;
      seen[before ? "before" : "inside"] += 1;
      (before ? assertBeforeCalendar : assertInsideCalendar)(schedule, label);
      assert.equal(formulaValue(formulaOf("COUPNCD", schedule)), period.next, label);
      assert.equal(formulaValue(formulaOf("COUPDAYSNC", schedule)), daysToNextCoupon(period, schedule.settlement, schedule.basis), label);
    });
    assert.ok(seen.before > 0 && seen.inside > 0, `seed ${baseSeed}: both kinds of schedule drawn ${JSON.stringify(seen)}`);
  });
});
