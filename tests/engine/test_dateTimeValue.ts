// DATEVALUE and TIMEVALUE read a date or a time written as text, as Excel does; anything that is
// not text, or text that holds no date (no time), is #VALUE!.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { dateValueOf, timeValueOf } from "../../src/engine/timeText.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";

const JAN_2_2020 = 43832;

describe("timeValueOf", () => {
  it("reads h:mm, h:mm:ss and AM / PM in any case", () => {
    assert.equal(timeValueOf("12:30"), 0.5208333333333334);
    assert.equal(timeValueOf("06:00:30"), (6 * 3600 + 30) / 86400);
    assert.equal(timeValueOf("2:30 PM"), 14.5 / 24);
    assert.equal(timeValueOf("12:00 am"), 0);
    assert.equal(timeValueOf("12:15 PM"), 12.25 / 24);
    assert.equal(timeValueOf("6 pm"), 0.75);
    assert.equal(timeValueOf("0:00:00.5"), 0.5 / 86400);
  });

  it("leaves out a date before the time", () => {
    assert.equal(timeValueOf("2020-01-02 06:00"), 0.25);
  });

  it("is null for a part out of range, a bare number, or what is no date before the time", () => {
    assert.equal(timeValueOf("24:00"), null);
    assert.equal(timeValueOf("12:60"), null);
    assert.equal(timeValueOf("0:00:60"), null);
    assert.equal(timeValueOf("13:00 PM"), null);
    assert.equal(timeValueOf("0 AM"), null);
    assert.equal(timeValueOf("6"), null);
    assert.equal(timeValueOf("x 06:00"), null);
    assert.equal(timeValueOf(""), null);
  });
});

describe("dateValueOf", () => {
  it("reads a date as a cell's text is read, a time after it left out", () => {
    assert.equal(dateValueOf("2020-01-02"), JAN_2_2020);
    assert.equal(dateValueOf("1/2/2020"), JAN_2_2020);
    assert.equal(dateValueOf("2/1/2020", true), JAN_2_2020);
    assert.equal(dateValueOf("2020-01-02 12:30"), JAN_2_2020);
    assert.equal(dateValueOf("Jan 2020"), JAN_2_2020 - 1);
  });

  it("is null for text that holds no date", () => {
    assert.equal(dateValueOf("x"), null);
    assert.equal(dateValueOf("12:30"), null);
    assert.equal(dateValueOf(""), null);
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
