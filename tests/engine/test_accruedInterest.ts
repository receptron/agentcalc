// ACCRINT's count of coupons on the quasi-coupon grid (src/engine/accruedInterest.ts): worked cases
// Excel recorded, the edges of the grid, and a generated property: on 30/360 with issue and
// settlement on grid dates k periods apart, TRUE accrues k coupons and FALSE k - j + 1, j the
// period first_interest ends. Rerun with ACCRINT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { accruedCoupons, type AccrualTerms } from "../../src/engine/accruedInterest.ts";
import { serialOf, shiftMonths } from "../../src/engine/bondDayCount.ts";
import { serialFromCivil } from "../../src/engine/serialCalendar.ts";
import { assertRelativelyClose } from "./closeness.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const date = (year: number, month: number, day: number): number => serialFromCivil(year, month, day);
const terms = (overrides: Partial<AccrualTerms>): AccrualTerms => ({
  issue: date(2024, 6, 1),
  firstInterest: date(2024, 3, 31),
  settlement: date(2024, 9, 15),
  rate: 0.05,
  par: 1000,
  frequency: 1,
  basis: 0,
  fromIssue: true,
  ...overrides,
});

describe("accruedCoupons: cases Excel recorded", () => {
  it("first_interest before issue: the days from issue to settlement over one period, TRUE or FALSE", () => {
    assertRelativelyClose(accruedCoupons(terms({})), 104 / 360, "TRUE");
    assertRelativelyClose(accruedCoupons(terms({ fromIssue: false })), 104 / 360, "FALSE");
    assertRelativelyClose(
      accruedCoupons(terms({ basis: 1, frequency: 4 })),
      106 / 91,
      "actual/actual, quarterly: 106 days over the 91 of the period ending at first_interest",
    );
  });

  it("Microsoft's example: settlement before first_interest, issue in the period ending at it", () => {
    const example = { issue: date(2008, 3, 1), firstInterest: date(2008, 8, 31), settlement: date(2008, 5, 1), frequency: 2 };
    assertRelativelyClose(accruedCoupons(terms(example)), 60 / 180, "TRUE");
    assertRelativelyClose(accruedCoupons(terms({ ...example, fromIssue: false })), 60 / 180, "FALSE");
  });

  it("FALSE after first_interest still counts from issue when issue is in the period ending at it", () => {
    const after = { issue: date(2008, 3, 1), firstInterest: date(2008, 5, 1), settlement: date(2008, 8, 31), frequency: 2, fromIssue: false };
    assertRelativelyClose(accruedCoupons(terms(after)), 1, "180 of 180 days");
  });

  it("actual/actual after first_interest divides by the period ending at first_interest", () => {
    const later = { issue: date(2021, 6, 1), firstInterest: date(2021, 12, 1), settlement: date(2022, 3, 1), frequency: 2, basis: 1 };
    assertRelativelyClose(accruedCoupons(terms(later)), 1 + 90 / 183, "not the 182 days of the period holding settlement");
  });

  it("FALSE drops the whole periods before first_interest and can go below zero", () => {
    const early = { issue: date(2017, 1, 1), firstInterest: date(2017, 12, 1), settlement: date(2017, 4, 1), frequency: 4, basis: 1, par: 3000, rate: 0.33 };
    const coupon = (3000 * 0.33) / 4;
    assertRelativelyClose(accruedCoupons(terms(early)) * coupon, 241.12362637362637, "TRUE");
    assertRelativelyClose(accruedCoupons(terms({ ...early, fromIssue: false })) * coupon, -253.8763736263736, "FALSE");
  });
});

describe("accruedCoupons: the edges of the grid", () => {
  it("a grid date before 1900-01-01 is NaN", () => {
    assert.ok(Number.isNaN(accruedCoupons(terms({ issue: 0, firstInterest: date(1900, 1, 31), settlement: date(1900, 2, 10) }))));
    assert.ok(Number.isNaN(accruedCoupons(terms({ issue: 0 }))), "a blank issue reaches back to serial 0");
  });

  it("the first grid date on serial 1 is still a date", () => {
    const fromFirst = { issue: 1, firstInterest: date(1901, 1, 1), settlement: date(1900, 7, 1) };
    assert.ok(Number.isFinite(accruedCoupons(terms(fromFirst))));
  });

  it("first_interest on issue or on settlement", () => {
    assertRelativelyClose(accruedCoupons(terms({ firstInterest: date(2024, 6, 1) })), 104 / 360, "on issue");
    assertRelativelyClose(accruedCoupons(terms({ issue: date(2023, 9, 15), firstInterest: date(2024, 9, 15) })), 1, "on settlement");
  });

  it("a month-end first_interest keeps the grid on month ends through February", () => {
    const monthEnd = { issue: date(2022, 8, 31), firstInterest: date(2024, 2, 29), settlement: date(2023, 5, 1), frequency: 2, fromIssue: false };
    assertRelativelyClose(accruedCoupons(terms(monthEnd)) * 3.75, -2.4791666666666665, "Excel's -2.479");
  });

  it("actual/365 counts each period as 365 / frequency days", () => {
    const example = { issue: date(2008, 3, 1), firstInterest: date(2008, 8, 31), settlement: date(2008, 5, 1), frequency: 2, basis: 3 };
    assertRelativelyClose(accruedCoupons(terms(example)) * 50, 16.71232876712329, "61 of 182.5 days");
  });
});

describe("ACCRINT's answer", () => {
  it("a blank issue is #NUM!, as Excel answers", () => {
    assert.equal(String(formulaValue("=ACCRINT(B2,DATE(2024,3,31),DATE(2024,9,15),0.05,1000,1,0,TRUE)")), "#NUM!");
  });

  it("issue on settlement is #NUM!", () => {
    assert.equal(String(formulaValue("=ACCRINT(DATE(2024,9,15),DATE(2024,3,31),DATE(2024,9,15),0.05,1000,1)")), "#NUM!");
  });
});

const baseSeed = Number(process.env["ACCRINT_SEED"] ?? Date.now() % 1_000_000);
const CASES = 500;
/** Below every month's last day, so no 30/360 rule moves a grid date. */
const LAST_SAFE_DAY = 27;
const STEPS_BY_FREQUENCY: Record<number, number> = { 1: 12, 2: 6, 4: 3 };

describe(`generated grid dates (seed ${baseSeed})`, () => {
  it("30/360, issue and settlement k periods apart on the grid: TRUE accrues k, FALSE k - j + 1", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const frequency = pick(random, [1, 2, 4]);
      const start = { year: 1910 + Math.floor(random() * 150), month: 1 + Math.floor(random() * 12), day: 1 + Math.floor(random() * LAST_SAFE_DAY) };
      const gridDate = (periods: number): number => serialOf(shiftMonths(start, periods * (STEPS_BY_FREQUENCY[frequency] ?? 0), false));
      const [k, j] = [1 + Math.floor(random() * 12), 1 + Math.floor(random() * 12)];
      const grid = { issue: gridDate(0), firstInterest: gridDate(j), settlement: gridDate(k), frequency, basis: pick(random, [0, 4]) };
      const label = `seed ${baseSeed}: ${JSON.stringify({ ...grid, k, j })}`;
      assertRelativelyClose(accruedCoupons(terms(grid)), k, `TRUE ${label}`);
      assertRelativelyClose(accruedCoupons(terms({ ...grid, fromIssue: false })), k - j + 1, `FALSE ${label}`);
    });
  });
});
