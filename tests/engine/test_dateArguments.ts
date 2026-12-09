// Excel 365 limits DATE's month to -32767 through 32766 (#NUM! outside) and reads a day outside
// -32768 through 32767 as 32767. A failure in the generated check prints the seed; rerun one with
// DATE_ARGUMENT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { dateDayArgument, dateMonthArgument } from "../../src/engine/dateArguments.ts";
import { dateSerialOf } from "../../src/engine/dateTimeParts.ts";
import { serialFromCivil } from "../../src/engine/serialCalendar.ts";
import { LAST_SERIAL } from "../../src/engine/date-calendar.ts";
import { NUM_ERROR, type SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { seededRandom } from "./seededRandom.ts";

const LOWEST_MONTH = -32767;
const HIGHEST_MONTH = 32766;
const LOWEST_DAY = -32768;
const HIGHEST_DAY = 32767;

describe("dateMonthArgument", () => {
  it("keeps a whole month from -32767 through 32766", () => {
    [LOWEST_MONTH, -1, 0, 1, 12, 13, HIGHEST_MONTH].forEach((month) => assert.equal(dateMonthArgument(month), month, String(month)));
  });

  it("truncates a fraction toward zero before the bounds are checked", () => {
    assert.equal(dateMonthArgument(HIGHEST_MONTH + 0.5), HIGHEST_MONTH);
    assert.equal(dateMonthArgument(LOWEST_MONTH - 0.5), LOWEST_MONTH);
    assert.ok(dateMonthArgument(-0.5) === 0, "-0.5 is month 0 (either zero)");
    assert.equal(dateMonthArgument(1.9), 1);
  });

  it("rejects a month from 32767 up or from -32768 down", () => {
    [HIGHEST_MONTH + 1, LOWEST_MONTH - 1, 1e6, -1e6, Number.MAX_VALUE, -Number.MAX_VALUE].forEach((month) =>
      assert.equal(dateMonthArgument(month), null, String(month)),
    );
  });

  it("rejects a month that is not finite", () => {
    [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY].forEach((month) => assert.equal(dateMonthArgument(month), null, String(month)));
  });
});

describe("dateDayArgument", () => {
  it("keeps a whole day from -32768 through 32767", () => {
    [LOWEST_DAY, -1, 0, 1, 31, 32, HIGHEST_DAY].forEach((day) => assert.equal(dateDayArgument(day), day, String(day)));
  });

  it("truncates a fraction toward zero before the bounds are checked", () => {
    assert.equal(dateDayArgument(HIGHEST_DAY + 0.5), HIGHEST_DAY);
    assert.equal(dateDayArgument(LOWEST_DAY - 0.5), LOWEST_DAY);
    assert.equal(dateDayArgument(-1.9), -1);
  });

  it("reads a day past either bound as 32767, without wrapping", () => {
    [HIGHEST_DAY + 1, LOWEST_DAY - 1, 65536, -65536, 1e6, -1e6, Number.MAX_VALUE, -Number.MAX_VALUE].forEach((day) =>
      assert.equal(dateDayArgument(day), HIGHEST_DAY, String(day)),
    );
  });

  it("reads a day that is not finite as 32767", () => {
    [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY].forEach((day) => assert.equal(dateDayArgument(day), HIGHEST_DAY, String(day)));
  });
});

describe("DATE month and day limits, against Excel's recorded answers", () => {
  recordedCases("date-argument-limits-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

const GENERATED_CASES = 3000;
const PART_SPREAD = 80000;
const baseSeed = Number(process.env["DATE_ARGUMENT_SEED"] ?? Date.now() % 1_000_000);

/** DATE as the rule states it: the month's first plus the days after it, #NUM! past a bound. */
function expectedSerial(year: number, month: number, day: number): number | SpreadsheetError {
  const wholeMonth = Math.trunc(month);
  if (wholeMonth < LOWEST_MONTH || wholeMonth > HIGHEST_MONTH) return NUM_ERROR;
  const wholeDay = Math.trunc(day);
  const readDay = wholeDay < LOWEST_DAY || wholeDay > HIGHEST_DAY ? HIGHEST_DAY : wholeDay;
  const serial = serialFromCivil(year, wholeMonth, 1) + readDay - 1;
  return serial < 0 || serial > LAST_SERIAL ? NUM_ERROR : serial;
}

const spreadPart = (random: () => number): number => (random() - 0.5) * PART_SPREAD;

describe("dateSerialOf over generated parts around the limits", () => {
  it(`follows the month and day limits (seed ${baseSeed})`, () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const year = 1900 + Math.floor(random() * 8100);
      const month = spreadPart(random);
      const day = spreadPart(random);
      assert.equal(dateSerialOf(year, month, day), expectedSerial(year, month, day), `seed ${baseSeed}: DATE(${year},${month},${day})`);
    });
  });
});
