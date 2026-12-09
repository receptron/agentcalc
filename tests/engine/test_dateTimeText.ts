// A date and time function given a time written as text (#299): Microsoft's HOUR, MINUTE and SECOND
// examples, and a cell holding `12:45`, were #VALUE!.
// The generated check: a date and time written as text reads as the date's serial plus the time's
// fraction. Rerun with DATETIMETEXT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { dateTimeValueOf, readingNow, timeAloneOf } from "../../src/engine/timeText.ts";
import { dateTimeArgument } from "../../src/engine/numericCoercion.ts";
import { dateToSerial } from "../../src/engine/date-utils.ts";
import { spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const READING = readingNow(false, new Date(Date.UTC(2026, 0, 1)));

describe("timeAloneOf", () => {
  it("reads a time written alone as a fraction of a day", () => {
    assert.equal(timeAloneOf("18:00"), 0.75);
    assert.equal(timeAloneOf(" 6 pm "), 0.75);
    assert.equal(timeAloneOf("12:30"), 0.5208333333333334);
    assert.equal(timeAloneOf("25:00"), 1.0416666666666667);
  });
  it("is null when a date, or nothing that is a time, is written", () => {
    ["", "   ", "6", "noon", "Jan 1", "2024-01-10", "Jan 1 6 pm", "2024-01-10 18:00", "6 pm 2024-01-10", "6 pm Jan 1", "6 pm x"].forEach((text) =>
      assert.equal(timeAloneOf(text), null, text),
    );
  });
});

describe("dateTimeValueOf", () => {
  it("reads a time alone or after a date, and nothing else", () => {
    assert.equal(dateTimeValueOf("12:00", READING), 0.5);
    assert.equal(dateTimeValueOf("2020-01-02 12:00", READING), 43832.5);
    assert.equal(dateTimeValueOf("2020-01-02", READING), null);
    assert.equal(dateTimeValueOf("x 12:00", READING), null);
    assert.equal(dateTimeValueOf("", READING), null);
  });
});

describe("dateTimeArgument", () => {
  it("reads a date, a date and time, or a time written as text", () => {
    assert.equal(dateTimeArgument("2020-01-02", READING), 43832);
    assert.equal(dateTimeArgument("2020/1/2 6:00 PM", READING), 43832.75);
    assert.deepEqual(dateTimeArgument("1/2/2020 6:00 PM", READING), spreadsheetError("#VALUE!"), "month/day/year is no date, as in Mac ja-JP Excel");
    assert.equal(dateTimeArgument("4:48:18 PM", READING), (16 * 3600 + 48 * 60 + 18) / 86400);
  });

  it("reads anything else as a number does", () => {
    assert.equal(dateTimeArgument(43832, READING), 43832);
    assert.equal(dateTimeArgument(true, READING), 1);
    assert.equal(dateTimeArgument("12", READING), 12);
    assert.deepEqual(dateTimeArgument("x", READING), spreadsheetError("#VALUE!"));
    assert.deepEqual(dateTimeArgument(spreadsheetError("#N/A"), READING), spreadsheetError("#N/A"));
  });
});

describe("the functions", () => {
  it("answer Microsoft's examples, the date written year first as Mac ja-JP Excel reads it", () => {
    assert.equal(formulaValue('=HOUR("2011/7/18 7:45")'), 7);
    assert.equal(formulaValue('=HOUR("7/18/2011 7:45")'), "#VALUE!");
    assert.equal(formulaValue('=MINUTE("12:45:00 PM")'), 45);
    assert.equal(formulaValue('=SECOND("4:48:18 PM")'), 18);
    assert.equal(formulaValue('=SECOND("4:48 PM")'), 0);
  });

  it("read a time held as text in a cell, and a date with a time", () => {
    assert.equal(valueBelow([["12:45"]], "=HOUR(A1)"), 12);
    assert.equal(formulaValue('=YEAR("15-Apr-2011 12:00")'), 2011);
    assert.equal(formulaValue('=DAYS("2021-03-15 18:00","2021-02-01")'), 42);
  });
});

const baseSeed = Number(process.env["DATETIMETEXT_SEED"] ?? Date.now() % 1_000_000);

const pad = (n: number): string => String(n).padStart(2, "0");

describe(`generated date and time texts (seed ${baseSeed})`, () => {
  it("read as the date's serial plus the time's fraction", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 500 }).forEach(() => {
      const [year, month, day] = [1950 + Math.floor(random() * 100), 1 + Math.floor(random() * 12), 1 + Math.floor(random() * 28)];
      const [hour, minute, second] = [Math.floor(random() * 24), Math.floor(random() * 60), Math.floor(random() * 60)];
      const text = `${year}-${pad(month)}-${pad(day)} ${hour}:${pad(minute)}:${pad(second)}`;
      const expected = dateToSerial(new Date(Date.UTC(year, month - 1, day))) + (hour * 3600 + minute * 60 + second) / 86400;
      const read = dateTimeArgument(text, READING);
      assert.equal(typeof read, "number", `seed ${baseSeed}: ${text}`);
      assert.ok(Math.abs(Number(read) - expected) < 1e-9, `seed ${baseSeed}: ${text}`);
    });
  });
});
