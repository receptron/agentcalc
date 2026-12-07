// DATEVALUE and TIMEVALUE read a date or a time written as text, as Excel does; anything that is
// not text, or text that holds no date (no time), is #VALUE!.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { dateValueOf, timeValueOf } from "../../src/engine/timeText.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";

const JAN_2_2020 = 43832;
const US = { preferDDMMYYYY: false, currentYear: 2026 };
const DAY_FIRST = { preferDDMMYYYY: true, currentYear: 2026 };

describe("timeValueOf", () => {
  it("reads h:mm, h:mm:ss and AM / PM in any case", () => {
    assert.equal(timeValueOf("12:30", US), 0.5208333333333334);
    assert.equal(timeValueOf("06:00:30", US), (6 * 3600 + 30) / 86400);
    assert.equal(timeValueOf("2:30 PM", US), 14.5 / 24);
    assert.equal(timeValueOf("12:00 am", US), 0);
    assert.equal(timeValueOf("12:15 PM", US), 12.25 / 24);
    assert.equal(timeValueOf("6 pm", US), 0.75);
    assert.equal(timeValueOf("0:00:00.5", US), 0.5 / 86400);
    assert.equal(timeValueOf("0 AM", US), 0);
    assert.equal(timeValueOf("0 PM", US), 0.5);
    assert.equal(timeValueOf("6 P", US), 0.75);
    assert.equal(timeValueOf("6:30 pm.", US), 0.7708333333333334);
  });

  it("leaves out a date before the time", () => {
    assert.equal(timeValueOf("2020-01-02 06:00", US), 0.25);
    assert.equal(timeValueOf("22-June-2000 6:45 AM", US), 0.28125);
  });

  it("keeps the fraction of a time with one field past its range", () => {
    assert.equal(timeValueOf("24:00", US), 0);
    assert.equal(timeValueOf("12:60", US), 0.5416666666666666);
    assert.equal(timeValueOf("0:00:60", US), 60 / 86400);
    assert.equal(timeValueOf("25:00", US), 25 / 24 - 1);
  });

  it("is 0 for a date alone", () => {
    assert.equal(timeValueOf("2026/1/1", US), 0);
    assert.equal(timeValueOf("Jul 5, 2000", US), 0);
  });

  it("is null for two fields past their range, a bare number, or what is no date before the time", () => {
    assert.equal(timeValueOf("99:99", US), null);
    assert.equal(timeValueOf("12:60 PM", US), null);
    assert.equal(timeValueOf("13:00 PM", US), null);
    assert.equal(timeValueOf("1:30PM", US), null);
    assert.equal(timeValueOf("6", US), null);
    assert.equal(timeValueOf("x 06:00", US), null);
    assert.equal(timeValueOf("", US), null);
  });
});

describe("dateValueOf", () => {
  it("reads a date as a cell's text is read, a time after it left out", () => {
    assert.equal(dateValueOf("2020-01-02", US), JAN_2_2020);
    assert.equal(dateValueOf("20/1/2", US), JAN_2_2020);
    assert.equal(dateValueOf("2/1/2020", DAY_FIRST), JAN_2_2020);
    assert.equal(dateValueOf("2020-01-02 12:30", US), JAN_2_2020);
    assert.equal(dateValueOf("Jan 2020", US), JAN_2_2020 - 1);
  });

  it("reads Microsoft's examples, a full month name, and dates through 9999", () => {
    assert.equal(dateValueOf("8/22/2011", US), null, "month/day/year is no date month-first, as in Mac ja-JP Excel");
    assert.equal(dateValueOf("8/22/2011", DAY_FIRST), 40777, "the day-first reading keeps its own");
    assert.equal(dateValueOf("22-MAY-2011", US), 40685);
    assert.equal(dateValueOf("2011/02/23", US), 40597);
    assert.equal(dateValueOf("22-June-2000", US), 36699);
    assert.equal(dateValueOf("Jul 5, 2000", US), 36712);
    assert.equal(dateValueOf("9999/12/31", US), 2958465);
  });

  it("puts a date written without its year in the current year", () => {
    assert.equal(dateValueOf("5-JUL", US), 46208);
    assert.equal(dateValueOf("Jul 5", US), 46208);
    assert.equal(dateValueOf("5-JUL", { preferDDMMYYYY: false, currentYear: 2020 }), 44017);
  });

  it("reads a two-digit year as Excel does: 00–29 this century, 30–99 the last", () => {
    assert.equal(dateValueOf("29/1/1", US), 47119);
    assert.equal(dateValueOf("30/1/1", US), 10959);
    assert.equal(dateValueOf("1/1/29", US), dateValueOf("2001-01-29", US), "three short numbers are year/month/day, as in Mac ja-JP Excel");
  });

  it("is null for a day no calendar has, or a year before 1900", () => {
    assert.equal(dateValueOf("2/30/2020", US), null);
    assert.equal(dateValueOf("1899-12-31", US), null);
    assert.equal(dateValueOf("5 Foo 2020", US), null);
  });

  it("adds the whole days of a time: 0 for a time alone, a day for a time past 24 hours", () => {
    assert.equal(dateValueOf("12:30", US), 0);
    assert.equal(dateValueOf("9999:59", US), 416);
    assert.equal(dateValueOf("2026-01-01 25:00:00", US), 46024);
    assert.equal(dateValueOf("2026/1/1 23:59:59.9999", US), 46024);
  });

  it("is null for text that holds no date", () => {
    assert.equal(dateValueOf("x", US), null);
    assert.equal(dateValueOf("x 12:30", US), null);
    assert.equal(dateValueOf("", US), null);
  });
});

describe("dates and times in either order", () => {
  it("reads a time before a date", () => {
    assert.equal(timeValueOf("6 PM 2026/7/7", US), 0.75);
    assert.equal(dateValueOf("6 PM 2026/7/7", US), dateValueOf("2026/7/7", US));
    assert.equal(dateValueOf("1:30 Aug 1", US), dateValueOf("Aug 1", US));
    assert.equal(timeValueOf("1:30 1/2", US), 0.0625);
  });

  it("reads a date right after the - that closes a time, and a month and day joined by -", () => {
    assert.equal(dateValueOf("1:30-5-5", US), dateValueOf("5/5", US));
    assert.equal(timeValueOf("1:30-5-5", US), 0.0625);
    assert.equal(dateValueOf("1:30-1/2", US), dateValueOf("1/2", US));
    assert.equal(dateValueOf("1:30 5-5", US), dateValueOf("5/5", US));
    assert.equal(dateValueOf("1:30 - 5-5", US), dateValueOf("5/5", US));
    assert.equal(dateValueOf("1:30-2026/7/7", US), dateValueOf("2026/7/7", US));
  });

  it("reads no month and day joined by - alone, nor a - date after no time", () => {
    ["5-5", "1:30-5", "1:30--5-5", "1:30-5-5 x", "6 PM-5-5", "1:30-5-50"].forEach((text) => assert.equal(dateValueOf(text, US), null, text));
  });

  it("reads and leaves out a date after a date and time", () => {
    assert.equal(timeValueOf("2026/1/1 1:30 1/2", US), 0.0625);
    assert.equal(dateValueOf("2026/1/1 1:30 1/2", US), dateValueOf("2026/1/1", US));
  });

  it("is null for a tab between date and time, a second time, or what is no date after the time", () => {
    ["2026/1/1\t1:30", "1:30 1:30", "1:30 0004", "2026/1/2 1:30 0004", "2026/1/2 1:30 1.5", "1:30 1/2 1/2", "1:30 2026年1月1日", "1:30 R8.1.1"].forEach(
      (text) => {
        assert.equal(timeValueOf(text, US), null, text);
        assert.equal(dateValueOf(text, US), null, text);
      },
    );
  });
});

describe("written dates DATEVALUE reads", () => {
  it("allows spaces around a year-first date's separators", () => {
    assert.equal(dateValueOf("2026 - 01 - 01", US), dateValueOf("2026-01-01", US));
    assert.equal(dateValueOf("2026 / 1 / 1", US), dateValueOf("2026/1/1", US));
  });

  it("reads month names with a comma before the year", () => {
    ["Jan1, 2026", "Jan 1 , 2026", "1-Jan 2026"].forEach((text) => assert.equal(dateValueOf(text, US), dateValueOf("2026-01-01", US), text));
    assert.equal(dateValueOf("Jan 1, 29", US), dateValueOf("2029-01-01", US));
  });

  it("refuses a long-year slash date with a first number past 12 when reading month first, or a year below 1900", () => {
    ["13/2/2026", "31/12/2023", "1/2/0026", "13/2/2026 1:30"].forEach((text) => assert.equal(dateValueOf(text, US), null, text));
    assert.equal(dateValueOf("13/2/2026", DAY_FIRST), dateValueOf("2026-02-13", US));
  });
});

describe("DATEVALUE and TIMEVALUE through the engine", () => {
  it("read a literal as written", () => {
    assert.equal(formulaValue('=DATEVALUE("2020-01-02")'), JAN_2_2020);
    assert.equal(formulaValue('=TIMEVALUE("2:30 PM")'), 14.5 / 24);
    assert.equal(formulaValue('=DATEVALUE("2020-01-02")+TIMEVALUE("06:00")'), JAN_2_2020 + 0.25);
  });

  it("read text a cell or a call answers", () => {
    assert.equal(valueBelow([["Mar 2021"]], "=DATEVALUE(A1)"), 44256);
    assert.equal(formulaValue('=TIMEVALUE("1"&":30")'), 1.5 / 24);
  });

  it("are #VALUE! for anything but text, and for text that holds no date or time", () => {
    assert.equal(formulaValue("=DATEVALUE(43831)"), "#VALUE!");
    assert.equal(formulaValue("=TIMEVALUE(0.5)"), "#VALUE!");
    assert.equal(formulaValue('=DATEVALUE("x")'), "#VALUE!");
    assert.equal(formulaValue('=TIMEVALUE("x")'), "#VALUE!");
  });

  it("answer an argument's error", () => {
    assert.equal(formulaValue("=DATEVALUE(1/0)"), "#DIV/0!");
    assert.equal(formulaValue("=TIMEVALUE(NA())"), "#N/A");
  });
});
