// The parts of a serial (#302): #NUM! outside the calendar, as Excel, where YEAR(-1) was 1899; and
// the time rounded to the second, so HOUR(0.9999999) is the next midnight's 0, not 24.
// The generated check: the parts put back together with DATE and TIME give the serial, to the second.
// Rerun with SERIALPARTS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { partsOfSerial } from "../../src/engine/serialParts.ts";
import { dateToSerial } from "../../src/engine/date-utils.ts";
import { LAST_SERIAL } from "../../src/engine/date-calendar.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

describe("partsOfSerial", () => {
  it("is #NUM! below 0 and past 9999-12-31", () => {
    [-1, -0.0001, LAST_SERIAL + 1, LAST_SERIAL + 0.999999999, Number.NaN, Number.POSITIVE_INFINITY].forEach((serial) =>
      assert.equal(isSpreadsheetErrorValue(partsOfSerial(serial)), true, String(serial)),
    );
  });

  it("rounds the time to the second, rolling into the next day", () => {
    assert.deepEqual(partsOfSerial(0.9999999), { year: 1899, month: 12, day: 31, hour: 0, minute: 0, second: 0 });
    assert.deepEqual(partsOfSerial(43832.75), { year: 2020, month: 1, day: 2, hour: 18, minute: 0, second: 0 });
    assert.deepEqual(partsOfSerial(LAST_SERIAL + 0.5), { year: 9999, month: 12, day: 31, hour: 12, minute: 0, second: 0 });
  });
});

describe("the functions", () => {
  it("answer #NUM! outside the calendar", () => {
    ["=YEAR(-1)", "=MONTH(-0.5)", "=DAY(-1)", "=HOUR(-0.5)", "=MINUTE(-0.1)", "=SECOND(3000000)", "=YEAR(2958466)"].forEach((formula) =>
      assert.equal(formulaValue(formula), "#NUM!", formula),
    );
  });

  it("answer the parts of a date and time, HOUR never 24", () => {
    assert.equal(formulaValue("=HOUR(0.9999999)"), 0);
    assert.equal(formulaValue("=HOUR(1.999999999)"), 0);
    assert.equal(formulaValue("=HOUR(0.75)"), 18);
    assert.equal(formulaValue("=YEAR(DATE(2008,7,5))"), 2008);
    assert.equal(formulaValue("=SECOND(TIME(16,48,18))"), 18);
  });
});

const baseSeed = Number(process.env.SERIALPARTS_SEED ?? Date.now() % 1_000_000);
const SECONDS_PER_DAY = 86400;

describe(`parts put back together (seed ${baseSeed})`, () => {
  it("give the serial, to the second", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 2000 }).forEach(() => {
      const serial = random() * LAST_SERIAL;
      const parts = partsOfSerial(serial);
      assert.equal(isSpreadsheetErrorValue(parts), false, `seed ${baseSeed}: ${serial}`);
      if (isSpreadsheetErrorValue(parts)) return;
      const rebuilt =
        dateToSerial(new Date(Date.UTC(parts.year, parts.month - 1, parts.day))) + (parts.hour * 3600 + parts.minute * 60 + parts.second) / SECONDS_PER_DAY;
      assert.ok(Math.abs(rebuilt - serial) <= 0.5 / SECONDS_PER_DAY + 1e-9, `seed ${baseSeed}: ${serial}`);
      assert.ok(parts.hour < 24 && parts.minute < 60 && parts.second < 60, `seed ${baseSeed}: ${serial}`);
    });
  });
});
