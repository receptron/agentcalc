// RESAMPLE: pandas' resample(rule).agg(function), empty periods kept. The pinned grids are pandas 3.1's;
// the generated checks hold for any dates; rerun with RESAMPLE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { periodRule, resamplePeriods } from "../../src/engine/functions/resample-math.ts";
import { serialFromCivil } from "../../src/engine/serialCalendar.ts";
import { NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const day = (year: number, month: number, date: number): number => serialFromCivil(year, month, date);
/** Sales on 2024-01-03 (Wed), 01-05, 03-20 and 03-21, as serials: February has none. */
const SALES = [
  [day(2024, 1, 3), 10],
  [day(2024, 1, 5), 5],
  [day(2024, 3, 20), 7],
  [day(2024, 3, 21), 1],
];

describe("periodRule", () => {
  it("reads pandas' aliases with a multiple and an anchor", () => {
    assert.deepEqual(periodRule("7D"), { kind: "fixed", stepMs: 7 * 86_400_000 });
    assert.deepEqual(periodRule("2w"), { kind: "week", endWeekday: 0, stepDays: 14 });
    assert.deepEqual(periodRule("w-Mon"), { kind: "week", endWeekday: 1, stepDays: 7 });
    assert.deepEqual(periodRule("MIN"), { kind: "fixed", stepMs: 60_000 });
    assert.deepEqual(periodRule("5ms"), { kind: "fixed", stepMs: 5 });
    assert.deepEqual(periodRule("106751D"), { kind: "fixed", stepMs: 106_751 * 86_400_000 });
    assert.equal(periodRule("106752D"), null);
    assert.equal(periodRule("999999999999999999999999999999D"), null);
    assert.equal(periodRule("9007199254740993MS"), null);
    assert.deepEqual(periodRule("W"), { kind: "week", endWeekday: 0, stepDays: 7 });
    assert.deepEqual(periodRule("2W-MON"), { kind: "week", endWeekday: 1, stepDays: 14 });
    assert.deepEqual(periodRule("MS"), { kind: "month", monthsPer: 1, startMonth: 0, stepMonths: 1, labelEnd: false });
    assert.deepEqual(periodRule("QE-NOV"), { kind: "month", monthsPer: 3, startMonth: 11, stepMonths: 3, labelEnd: true });
    assert.deepEqual(periodRule("YS-APR"), { kind: "month", monthsPer: 12, startMonth: 3, stepMonths: 12, labelEnd: false });
    assert.deepEqual(periodRule("YE"), { kind: "month", monthsPer: 12, startMonth: 0, stepMonths: 12, labelEnd: true });
  });

  it("refuses what pandas would not read as a period, or reads otherwise", () => {
    ["", "M", "Q", "Y", "0D", "-1D", "1.5D", "W-XYZ", "MS-JAN", "ME-DEC", "D-MON", "QS-SUN", "me", "qs", "QS-feb", "Ms", "H", "S", "7 D"].forEach((text) =>
      assert.equal(periodRule(text), null, text),
    );
  });
});

// Under half a millisecond, as a time typed to the millisecond and read back leaves it.
const BELOW_A_MILLISECOND = 0.4 / 86_400_000;

describe("resamplePeriods", () => {
  it("lays out every period from the first date's to the last's, rows in order", () => {
    const dates = [day(2024, 3, 20), day(2024, 1, 3), day(2024, 1, 5)];
    assert.deepEqual(resamplePeriods(dates, "MS"), { labels: [day(2024, 1, 1), day(2024, 2, 1), day(2024, 3, 1)], members: [[1, 2], [], [0]] });
    assert.deepEqual(resamplePeriods([45292.8, 45292.1, 45293, 45292.1], "D"), { labels: [45292, 45293], members: [[1, 3, 0], [2]] });
    assert.deepEqual(resamplePeriods(dates, "ME"), { labels: [day(2024, 1, 31), day(2024, 2, 29), day(2024, 3, 31)], members: [[1, 2], [], [0]] });
    assert.deepEqual(resamplePeriods([day(2024, 1, 7), day(2024, 1, 8)], "W"), { labels: [day(2024, 1, 7), day(2024, 1, 14)], members: [[0], [1]] });
    assert.deepEqual(resamplePeriods([day(2024, 2, 1) - BELOW_A_MILLISECOND, day(2024, 1, 31)], "MS"), {
      labels: [day(2024, 1, 1), day(2024, 2, 1)],
      members: [[1], [0]],
    });
    assert.deepEqual(resamplePeriods([day(2024, 2, 1) - BELOW_A_MILLISECOND, day(2024, 2, 1) + BELOW_A_MILLISECOND], "D"), {
      labels: [day(2024, 2, 1)],
      members: [[0, 1]],
    });
  });

  it("refuses a rule that is none, a date before 0, and more periods than a sheet has rows", () => {
    assert.equal(resamplePeriods([1], "M"), VALUE_ERROR);
    assert.equal(resamplePeriods([-1], "D"), NUM_ERROR);
    assert.equal(resamplePeriods([0, 50_000], "s"), NUM_ERROR);
    assert.equal(resamplePeriods([], "D"), NUM_ERROR);
  });
});

describe("RESAMPLE", () => {
  it("keeps the month with no sales, as GROUPBY over EOMONTH cannot", () => {
    assert.deepEqual(spilledBeside('=RESAMPLE(A1:A4,B1:B4,"MS",SUM)', SALES), [
      [day(2024, 1, 1), 15],
      [day(2024, 2, 1), 0],
      [day(2024, 3, 1), 8],
    ]);
    assert.deepEqual(spilledBeside('=RESAMPLE(A1:A4,B1:B4,"QE",COUNT)', SALES), [[day(2024, 3, 31), 4]]);
  });

  it("anchors weeks and labels them by their last day, an empty one's AVERAGE #N/A as pandas' NaN", () => {
    const weeks = spilledBeside('=RESAMPLE(A1:A4,B1:B4,"W-MON",AVERAGE)', SALES);
    assert.equal(weeks.length, 12);
    assert.deepEqual(weeks[0], [day(2024, 1, 8), 7.5]);
    assert.deepEqual(weeks[1], [day(2024, 1, 15), "#N/A"]);
    assert.deepEqual(weeks.at(-1), [day(2024, 3, 25), 4]);
  });

  it("gives the function a period's values by date, as pandas sorts before it aggregates", () => {
    assert.deepEqual(
      spilledBeside('=RESAMPLE(A1:A3,B1:B3,"D",LAMBDA(v,INDEX(v,1)))', [
        [45292.8, 1],
        [45292.1, 2],
        [45293, 3],
      ]),
      [
        [45292, 2],
        [45293, 3],
      ],
    );
  });

  it("gives an empty period's function a blank cell, which ISBLANK reads as blank", () => {
    assert.deepEqual(
      spilledBeside('=RESAMPLE(A1:A2,B1:B2,"D",LAMBDA(v,ISBLANK(v)))', [
        [45292, 1],
        [45294, 2],
      ]),
      [
        [45292, false],
        [45293, true],
        [45294, false],
      ],
    );
  });

  it("aggregates each value column, a LAMBDA included", () => {
    const rows = SALES.map(([date, amount]) => [date ?? 0, amount ?? 0, 1]);
    assert.deepEqual(spilledBeside('=RESAMPLE(A1:A4,B1:C4,"YS",LAMBDA(v,SUM(v)*2))', rows), [[day(2024, 1, 1), 46, 8]]);
  });
});

describe("RESAMPLE", () => {
  it("refuses dates in a row or with a blank, values of another height, a rule that is none, and a function that is not one", () => {
    assert.equal(spilledBeside('=RESAMPLE(A1:A4,B1:B3,"MS",SUM)', SALES)[0]?.[0], "#VALUE!");
    assert.equal(spilledBeside('=RESAMPLE(A1:A4,B1:B4,"M",SUM)', SALES)[0]?.[0], "#VALUE!");
    assert.equal(spilledBeside("=RESAMPLE(A1:A4,B1:B4,7,SUM)", SALES)[0]?.[0], "#VALUE!");
    assert.equal(spilledBeside('=RESAMPLE(A1:A4,B1:B4,"MS",NOPE)', SALES)[0]?.[0], "#VALUE!");
    assert.equal(
      spilledBeside('=RESAMPLE(A1:A2,B1:B2,"MS",SUM)', [
        ["", 1],
        ["2024-01-02", 2],
      ])[0]?.[0],
      "#VALUE!",
    );
    assert.equal(formulaValue('=RESAMPLE({1,2},{1,2},"D",SUM)'), "#VALUE!");
    assert.equal(formulaValue('=RESAMPLE({-1;2},{1;2},"D",SUM)'), "#NUM!");
  });
});

const baseSeed = Number(process.env["RESAMPLE_SEED"] ?? Date.now() % 1_000_000);
const CASES = 150;
const MAX_LENGTH = 15;
const RULES = ["D", "3D", "6h", "W", "W-THU", "2W", "MS", "ME", "2MS", "3ME", "QS", "QE-NOV", "YS", "YE-MAR"];
const SPAN_DAYS = 900;

/** Two days with a day of no dates between them, the function over the one value column. */
const middleDay = (functionArg: string, values: [number | string, number | string] = [1, 2]): unknown =>
  spilledBeside(`=RESAMPLE(A1:A2,B1:B2,"D",${functionArg})`, [
    [45292, values[0]],
    [45294, values[1]],
  ])[1]?.[1];

/** Three days, the middle one's value blank, the function over the one value column: that day is not empty. */
const blankMiddleDay = (name: string): unknown =>
  spilledBeside(`=RESAMPLE(A1:A3,B1:B3,"D",${name})`, [
    [45292, 1],
    [45293, ""],
    [45294, 2],
  ])[1]?.[1];

/** Two groups, "a" with an empty day between its two, "b" with none. */
const GROUPED_DAYS = [
  [45292, 1, "a"],
  [45294, 2, "a"],
  [45292, 3, "b"],
  [45293, 4, "b"],
];

describe("RESAMPLE's period with no dates answers as pandas 3.1.2 does", () => {
  it("SUM, COUNT, COUNTA and COUNTBLANK are 0, as pandas' sum, count, nunique and count of missing values", () => {
    ["SUM", "COUNT", "COUNTA", "COUNTBLANK", "sum", "countblank"].forEach((name) => assert.equal(middleDay(name), 0, name));
  });

  it("PRODUCT is 1, as pandas' prod", () => {
    ["PRODUCT", "product"].forEach((name) => assert.equal(middleDay(name), 1, name));
    assert.deepEqual(
      spilledBeside('=RESAMPLE(A1:A3,B1:B3,"D",PRODUCT)', [
        [45292, 2],
        [45294, 3],
        [45294.5, 5],
      ]),
      [
        [45292, 2],
        [45293, 1],
        [45294, 15],
      ],
    );
  });

  it("any other function is #N/A, as pandas' NaN", () => {
    ["AVERAGE", "MAX", "MIN", "MEDIAN", "STDEV", "VAR", "average"].forEach((name) => assert.equal(middleDay(name), "#N/A", name));
  });

  it("a LAMBDA is still called on one blank cell", () => {
    assert.equal(middleDay("LAMBDA(v,ROWS(v)*10+IF(ISBLANK(v),1,0))"), 11);
  });
});

describe("RESAMPLE's other periods are as before", () => {
  it("a period whose dates hold only blanks is not empty: the function runs over them", () => {
    assert.equal(blankMiddleDay("AVERAGE"), "#DIV/0!");
    assert.equal(blankMiddleDay("MAX"), 0);
    assert.equal(blankMiddleDay("SUM"), 0);
    assert.equal(blankMiddleDay("COUNTBLANK"), 1);
  });

  it("by group, only a group's own empty periods answer #N/A", () => {
    assert.deepEqual(spilledBeside('=RESAMPLE(A1:A4,B1:B4,"D",MAX,C1:C4)', GROUPED_DAYS), [
      ["a", 45292, 1],
      ["a", 45293, "#N/A"],
      ["a", 45294, 2],
      ["b", 45292, 3],
      ["b", 45293, 4],
    ]);
  });
});

describe(`for any dates (seed ${baseSeed})`, () => {
  it("each row lands in exactly one period, its label on the right side of its date, and the labels rise", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const rule = RULES[Math.floor(random() * RULES.length)] ?? "D";
      const dates = Array.from({ length: 1 + Math.floor(random() * MAX_LENGTH) }, () => 40_000 + Math.round(random() * SPAN_DAYS * 24) / 24);
      const periods = resamplePeriods(dates, rule);
      assert.ok(typeof periods === "object" && "labels" in periods, rule);
      const placed = periods.members.flat();
      assert.equal(placed.length, dates.length, `seed ${baseSeed}: ${rule} ${dates.join(",")}`);
      assert.equal(new Set(placed).size, dates.length, `seed ${baseSeed}: ${rule} ${dates.join(",")}`);
      periods.labels.slice(1).forEach((label, index) => assert.ok(label > (periods.labels[index] ?? 0), `seed ${baseSeed}: ${rule}`));
      const endLabelled = /^\d*(W|ME|QE|YE)/.test(rule);
      periods.members.forEach((rows, period) =>
        rows.forEach((row) => {
          const date = dates[row] ?? 0;
          const label = periods.labels[period] ?? 0;
          assert.ok(endLabelled ? Math.floor(date) <= label : date >= label, `seed ${baseSeed}: ${rule} date ${date} label ${label}`);
        }),
      );
      assert.ok(periods.members[0]?.length && periods.members.at(-1)?.length, `seed ${baseSeed}: the first and last periods hold a date`);
    });
  });
});
