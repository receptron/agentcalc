// WEEKDAY reads its serial's day rounded to the second, as DAY does: 23:59:59.6 is the next day. Expected
// answers are Excel's, as formulon recorded them. The generated check writes a serial a fraction of a
// second before or after midnight and compares it with the whole day it rounds to; rerun one seed with
// WEEKDAY_SECOND_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { LAST_SERIAL, weekdayOf } from "../../src/engine/date-calendar.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { expectAll, formulaValue } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const SECOND = 1 / 86400;
// 2024-03-07, a Thursday.
const THURSDAY = 45358;

describe("weekdayOf, read to the second", () => {
  it("counts a time less than half a second before midnight as the next day", () => {
    assert.equal(weekdayOf(THURSDAY + 1 - 0.4 * SECOND), 6);
    assert.equal(weekdayOf(THURSDAY + 1 - 0.4 * SECOND, 2), 5);
    assert.equal(weekdayOf(THURSDAY + 1 - 0.4 * SECOND, 3), 4);
  });

  it("keeps the day for a time more than half a second before midnight, or any earlier time", () => {
    assert.equal(weekdayOf(THURSDAY + 1 - 0.6 * SECOND), 5);
    assert.equal(weekdayOf(THURSDAY + 0.75), 5);
    assert.equal(weekdayOf(THURSDAY + 0.4 * SECOND), 5);
    assert.equal(weekdayOf(THURSDAY), 5);
  });

  it("is #NUM! for a serial that rounds past the last day, and keeps the last day otherwise", () => {
    assert.equal(weekdayOf(LAST_SERIAL + 1 - 0.4 * SECOND), NUM_ERROR);
    assert.equal(weekdayOf(LAST_SERIAL + 1 - 0.6 * SECOND), 6);
    assert.equal(weekdayOf(LAST_SERIAL), 6);
  });

  it("keeps refusing a negative serial and an unknown return type", () => {
    assert.equal(weekdayOf(-0.4 * SECOND), NUM_ERROR);
    assert.equal(weekdayOf(-1), NUM_ERROR);
    assert.equal(weekdayOf(THURSDAY + 1 - 0.4 * SECOND, 4), NUM_ERROR);
    assert.equal(weekdayOf(Number.NaN), NUM_ERROR);
  });
});

describe("WEEKDAY of a serial near midnight", () => {
  it("answers as Excel recorded it, and as DAY reads the same serial", () => {
    expectAll([
      ["=WEEKDAY(40000.9999999)", 3],
      ["=DAY(40000.9999999)", 7],
      ["=WEEKDAY(40000.9999942)", 2],
      ["=WEEKDAY(40000.4999943)", 2],
      ["=WEEKDAY(2958465.9999999)", "#NUM!"],
      ["=WEEKDAY(40000.9999999,2)", 2],
    ]);
  });
});

const baseSeed = Number(process.env["WEEKDAY_SECOND_SEED"] ?? Date.now() % 1_000_000);
const GENERATED_CASES = 200;
const DAY_SPAN = 60000;
// Fractions of a second before (negative) or after midnight, away from the half-second tie.
const SECOND_OFFSETS = [-0.9, -0.6, -0.4, -0.1, 0, 0.1, 0.4, 0.6];
const TIE = 0.5;
const RETURN_TYPES = [1, 2, 3, 11, 17];

describe(`a generated serial near midnight (seed ${baseSeed})`, () => {
  it("answers as the whole day it rounds to at the second", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const midnight = 1 + Math.floor(random() * DAY_SPAN);
      const offset = pick(random, SECOND_OFFSETS);
      const type = pick(random, RETURN_TYPES);
      const roundedDay = offset > -TIE && offset < 0 ? midnight : Math.floor(midnight + offset * SECOND);
      const written = `=WEEKDAY(${midnight + offset * SECOND},${type})`;
      assert.equal(formulaValue(written), formulaValue(`=WEEKDAY(${roundedDay},${type})`), `seed ${baseSeed}: ${written}`);
    });
  });
});
