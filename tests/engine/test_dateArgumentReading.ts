// How DAYS360, DATEDIF, WORKDAY and NETWORKDAYS read their dates, day counts and holidays, against
// Excel's recorded answers, then over generated arguments: DAYS360 reads each date to the second,
// DATEDIF drops each date's time, WORKDAY floors its day count, and holiday text that is no date is
// #VALUE!. Rerun with DATE_ARGS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { days360 } from "../../src/engine/dayCount.ts";
import { computeDatedif } from "../../src/engine/datedif.ts";
import { addWorkdays } from "../../src/engine/date-calendar.ts";
import { holidayDates } from "../../src/engine/holidayArgument.ts";
import { civilFromSerial, daySerialToTheSecond, excelDaysInMonth } from "../../src/engine/serialCalendar.ts";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NA_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { expectAll, valueBelow } from "./formulaAnswers.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

describe("recorded answers (formulon's Mac 365 goldens, IronCalc's workbooks)", () => {
  it("DAYS360 reads a date to the second, serial 0 as 1900-01-00", () => {
    expectAll([
      ["=DAYS360(DATE(2025,1,1)+0.0000001,DATE(2025,1,1)+0.9999999)", 1],
      ["=DAYS360(DATE(2025,1,1)+0.9999999,DATE(2025,1,2)+0.0000001)", 0],
      ["=DAYS360(45992.000001,46000.999999)", 9],
      ["=DAYS360(0.9999999,31)", 30],
      ["=DAYS360(10,0)", -10],
      ["=DAYS360(TRUE,0)", -1],
      ["=DAYS360(DATE(2025,1,1),0)", -45001],
    ]);
  });

  it("DATEDIF drops the times, refuses a negative date and answers an error unit", () => {
    expectAll([
      ['=DATEDIF(0.9999999,10,"d")', 10],
      ['=DATEDIF(DATE(2025,1,1)+TIME(20,30,0),DATE(2025,1,10)+TIME(16,30,0),"D")', 9],
      ['=DATEDIF(DATE(2025,1,10)+TIME(20,30,0),DATE(2025,1,10)+TIME(16,30,0),"D")', 0],
      ['=DATEDIF(-50,50,"D")', "#NUM!"],
      ["=DATEDIF(DATE(2020,3,15),DATE(2024,7,1),NA())", "#N/A"],
      ['=DATEDIF(DATE(1901,1,31),DATE(1901,3,1),"MD")', -2],
      ['=DATEDIF(DATE(1904,1,31),DATE(1904,3,1),"MD")', -1],
    ]);
  });

  it("WORKDAY floors a day count; holidays refuse text and dates outside Excel's", () => {
    expectAll([
      ["=N(WORKDAY(DATE(2024,1,3),-0.5))", 45293],
      ["=N(WORKDAY.INTL(DATE(2024,1,3),-2.9,1))", 45289],
      ["=N(WORKDAY(DATE(2025,1,10),-0.000000001))", 45666],
      ["=N(WORKDAY(DATE(2024,1,3),0.9999999))", 45294],
      ["=NETWORKDAYS(DATE(2025,1,1),DATE(2026,1,1),-2)", "#NUM!"],
      ["=NETWORKDAYS(DATE(2024,1,1),DATE(2024,1,5),{45293,45294})", 3],
    ]);
    assert.equal(valueBelow([["abc"]], "=NETWORKDAYS(DATE(2025,1,1),DATE(2026,1,1),A1)"), "#VALUE!");
    assert.equal(valueBelow([["abc"]], "=WORKDAY(DATE(2025,1,10),10,A1)"), "#VALUE!");
    assert.equal(valueBelow([["2024-01-02"], [45294]], "=NETWORKDAYS(DATE(2024,1,1),DATE(2024,1,5),A1:A2)"), 3);
  });
});

const seed = Number(process.env["DATE_ARGS_SEED"] ?? Date.now() % 1_000_000);
const CASES = 400;
const DECEMBER = 12;
// Serial 0 is day 0 of January 1900, so its MD to 31 January is the whole 31.
const LONGEST_MONTH = 31;
const LAST_SERIAL = 2958465;
const EARLY_DAYS = 120;
const WORKDAY_SPAN = 40;
const WALK_MARGIN = 500;
const FRACTIONS = [0, 0.0000001, 0.25, 0.5, 0.99999, 0.999999, 0.9999999] as const;
const randomSerial = (random: Random): number => Math.floor(random() * LAST_SERIAL) + pick(random, FRACTIONS);
const smallSerial = (random: Random): number => Math.floor(random() * EARLY_DAYS) + pick(random, FRACTIONS);
const anySerial = (random: Random): number => (random() < 0.2 ? smallSerial(random) : randomSerial(random));

const readText = (text: string): number | typeof VALUE_ERROR => (text === "2024-01-04" ? 45295 : VALUE_ERROR);

describe(`generated arguments (seed ${seed})`, () => {
  it("DAYS360 of two serials is DAYS360 of their days read to the second", () => {
    const random = seededRandom(seed);
    Array.from({ length: CASES }).forEach(() => {
      const [start, end, european] = [anySerial(random), anySerial(random), random() < 0.5];
      const wholeDays = days360(daySerialToTheSecond(start), daySerialToTheSecond(end), european);
      assert.equal(days360(start, end, european), wholeDays, `seed ${seed}: ${start} ${end}`);
    });
  });

  it("DATEDIF answers as for the whole days; MD is the day difference, wrapped by the month before the end", () => {
    const random = seededRandom(seed + 1);
    Array.from({ length: CASES }).forEach(() => {
      const [first, second] = [anySerial(random), anySerial(random)];
      const [start, end] = first <= second ? [first, second] : [second, first];
      ["Y", "M", "D", "MD", "YM", "YD"].forEach((unit) =>
        assert.equal(computeDatedif(start, end, unit), computeDatedif(Math.floor(start), Math.floor(end), unit), `seed ${seed}: ${start} ${end} ${unit}`),
      );
      const [from, to] = [civilFromSerial(Math.floor(start)), civilFromSerial(Math.floor(end))];
      const monthBefore = to.month === 1 ? excelDaysInMonth(to.year - 1, DECEMBER) : excelDaysInMonth(to.year, to.month - 1);
      const md = computeDatedif(start, end, "MD");
      assert.ok(
        typeof md === "number" && (md - (to.day - from.day)) % monthBefore === 0 && md <= LONGEST_MONTH && md > -monthBefore,
        `seed ${seed}: ${start} ${end}`,
      );
    });
  });

  it("WORKDAY walks as many days as its count floored", () => {
    const random = seededRandom(seed + 2);
    Array.from({ length: CASES }).forEach(() => {
      const start = Math.floor(random() * (LAST_SERIAL - 2 * WALK_MARGIN)) + WALK_MARGIN;
      const days = (random() - 0.5) * WORKDAY_SPAN;
      assert.equal(addWorkdays(start, days), addWorkdays(start, Math.floor(days)), `seed ${seed}: ${start} ${days}`);
    });
  });

  it("holidays: an error cell is the answer, then text that is no date is #VALUE!, else the numbers in order", () => {
    const random = seededRandom(seed + 3);
    const CELLS: readonly CellValue[] = [45293, 45300.5, "45301", "", "abc", "2024-01-04", true, NA_ERROR, DIV_ZERO_ERROR];
    Array.from({ length: CASES }).forEach(() => {
      const cells = Array.from({ length: Math.floor(random() * 5) }, () => pick(random, CELLS));
      const firstError = cells.find(isSpreadsheetErrorValue);
      const expected =
        firstError ??
        (cells.includes("abc")
          ? VALUE_ERROR
          : cells.flatMap((cell) => (cell === "2024-01-04" ? [45295] : typeof cell === "number" ? [cell] : cell === "45301" ? [45301] : [])));
      assert.deepEqual(holidayDates(cells, readText), expected, `seed ${seed}: ${JSON.stringify(cells)}`);
    });
  });
});
