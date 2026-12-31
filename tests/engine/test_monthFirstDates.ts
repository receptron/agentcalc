// Date text with a numeric month in a workbook whose order is month first, read as Mac en-US Excel
// reads it (#1289). The expected answers are en-US Excel's recorded ones (formulon Mac 365 en-US:
// datevalue_timevalue, locale_profile_rules, value_coercion_probes, value_date_text_*).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { monthFirstDateReading, numericDateReading } from "../../src/engine/numericDateText.ts";
import { serialOfWrittenDay } from "../../src/engine/writtenDateParts.ts";
import { calculateSheet } from "../../src/engine/index.ts";
import type { CalculateOptions, CellValue } from "../../src/engine/types.ts";
import { seededRandom } from "./seededRandom.ts";
import { dateReadingFormula, dateText } from "./generatedDateText.ts";
import { pinRecordingClock, RECORDING_YEAR } from "./recordingClock.ts";

const YEAR = RECORDING_YEAR;
const read = (text: string): number | null | undefined => {
  const reading = monthFirstDateReading(text, YEAR);
  return reading === null ? undefined : reading.serial;
};
const day = (year: number, month: number, date: number): number | null => serialOfWrittenDay(year, month, date);

describe("monthFirstDateReading", () => {
  it("reads three short numbers as month/day/year, the year in its century, and no other order", () => {
    assert.equal(read("1/2/3"), day(2003, 1, 2));
    assert.equal(read("3/15/29"), day(2029, 3, 15));
    assert.equal(read("1/13/26"), day(2026, 1, 13));
    assert.equal(read("29-03-15"), null);
    assert.equal(read("95-07-04"), null);
    assert.equal(read("26-01-01"), null);
    assert.equal(read("29/1/1"), null);
  });

  it("reads a dashed date with a four-digit year month first, from 1900", () => {
    assert.equal(read("10-12-1999"), day(1999, 10, 12));
    assert.equal(read("3-2-2023"), day(2023, 3, 2));
    assert.equal(read("13-2-2023"), null);
    assert.equal(read("1-2-0026"), null);
  });

  it("reads two numbers as month/day of the year, else month/year on the first day", () => {
    assert.equal(read("1/13"), day(YEAR, 1, 13));
    assert.equal(read("1 / 2"), day(YEAR, 1, 2));
    assert.equal(read("2/30"), day(1930, 2, 1));
    assert.equal(read("1/0"), day(2000, 1, 1));
    assert.equal(read("12/32"), day(1932, 12, 1));
    assert.equal(read("1/2026"), day(2026, 1, 1));
    assert.equal(read("13/1"), null);
    assert.equal(read("0/1"), null);
    assert.equal(read("1/203"), null);
  });

  it("leaves other text to the other readers", () => {
    ["", "1/2/2026", "2026/1", "2026-01-02", "Jan 2", "1.2.3", "1/2/3/4", "a/b", "1/", "/1"].forEach((text) => assert.equal(read(text), undefined, text));
  });
});

const answerOf = (formula: string, options: CalculateOptions): CellValue => {
  const data = [[{ v: day(2025, 3, 4) ?? 0 }], [{ v: day(2001, 1, 26) ?? 0 }], [{ v: "3/4/2025" }], [{ v: formula }]];
  return calculateSheet({ name: "S", data }, undefined, { skipFormatting: true, ...options }).data[3]?.[0] ?? null;
};
const MONTH_FIRST: CalculateOptions = { monthFirstDates: true };

describe("formula date text in a month-first workbook", () => {
  it("answers as en-US Excel recorded, where the default reading refuses or reads year first", () => {
    const recorded: [string, CellValue][] = [
      ['=DATEVALUE("03/04/2025")=DATE(2025,3,4)', true],
      ['=VALUE("1/2/2026")=DATE(2026,1,2)', true],
      ['=DATEVALUE("3/15/29")=DATE(2029,3,15)', true],
      ['=VALUE("3-2-2023")=DATE(2023,3,2)', true],
      ['=VALUE("1/2/3")=DATE(2003,1,2)', true],
      ['=VALUE("2/30")=DATE(1930,2,1)', true],
      ['=ISERROR(DATEVALUE("29-03-15"))', true],
      ['=ISERROR(VALUE("13/1"))', true],
      ['=ISERROR(VALUE("2026/1"))', true],
      ['=ISERROR(VALUE("31/4"))', true],
      ['=ISERROR(VALUE("13/2/2026"))', true],
      ['=COUNTIF(A1:A3,"3/4/2025")', 2],
      ['=YEAR("3/4/25")', 2025],
      ['=TEXT("3/4/2025","yyyy-mm-dd")', "2025-03-04"],
    ];
    recorded.forEach(([formula, expected]) => assert.deepEqual(answerOf(formula, MONTH_FIRST), expected, formula));
  });

  it("follows a referenced sheet's own order when another sheet reads its formula", () => {
    const own = { name: "Own", data: [[{ v: '=DATEVALUE("03/04/2025")' }]], monthFirstDates: true };
    const reader = { name: "Reader", data: [[{ v: "=Own!A1=DATE(2025,3,4)" }]] };
    assert.equal(calculateSheet(reader, [reader, own], { skipFormatting: true }).data[0]?.[0], true);
  });

  it("is ignored under the day-first order", () => {
    assert.equal(answerOf('=DATEVALUE("03/04/2025")=DATE(2025,4,3)', { preferDDMMYYYY: true, monthFirstDates: true }), true);
  });
});

// The time a generated text may end with, so the date before it can be asked about alone.
const TRAILING_TIME = /\s+(?:\d{1,2}:\d{2}(?::\d{2})?|\d{1,2} PM)$/;
const claimed = (text: string): boolean => {
  const date = text.replace(TRAILING_TIME, "");
  return monthFirstDateReading(date, YEAR) !== null || numericDateReading(date, YEAR) !== null;
};

const SEED = Number(process.env["MONTH_FIRST_DATES_SEED"] ?? 1289);
const CASES = 400;

describe(`generated date text (seed ${SEED})`, () => {
  pinRecordingClock();

  const random = seededRandom(SEED);
  const generated = Array.from({ length: CASES }, () => {
    const text = dateText(random);
    return { text, formula: dateReadingFormula(random, text) };
  });

  it("reads the same day first whether or not the workbook says month first", () => {
    generated.forEach(({ formula }) =>
      assert.deepEqual(answerOf(formula, { preferDDMMYYYY: true, monthFirstDates: true }), answerOf(formula, { preferDDMMYYYY: true }), formula),
    );
  });

  it("parts from the default reading only on text one of the numeric-month readers claims", () => {
    generated.filter(({ text }) => !claimed(text)).forEach(({ formula }) => assert.deepEqual(answerOf(formula, MONTH_FIRST), answerOf(formula, {}), formula));
  });
});
