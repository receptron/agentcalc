// A number no date can show, under a date or time code in a cell's display (#284): Excel shows #####.
// The generated check: any serial from 0 to 9999-12-31 shows as before, never #####.
// Rerun with UNRENDERABLE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatNumber } from "../../src/engine/formatter.ts";
import { LAST_SERIAL } from "../../src/engine/date-calendar.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const HIDDEN = "#####";

describe("the display of a number no date can show", () => {
  it("is ##### below 0 or past 9999-12-31, under any date or time code", () => {
    assert.equal(formatNumber(-1, "yyyy-mm-dd"), HIDDEN);
    assert.equal(formatNumber(-0.5, "h:mm"), HIDDEN);
    assert.equal(formatNumber(-0.5, "[h]:mm"), HIDDEN);
    assert.equal(formatNumber(4000000, "[h]:mm"), HIDDEN);
    assert.equal(formatNumber(LAST_SERIAL + 1, "m/d/yyyy;@"), HIDDEN);
  });

  it("shows a date at both ends of the calendar, a negative number in a date section, and a number code", () => {
    assert.equal(formatNumber(LAST_SERIAL + 0.5, "yyyy-mm-dd h:mm"), "9999-12-31 12:00");
    assert.equal(formatNumber(0, "h:mm"), "0:00");
    assert.equal(formatNumber(-43832, "0;yyyy-mm-dd"), "2020-01-02");
    assert.equal(formatNumber(-5, "0.00"), "-5.00");
  });

  it("leaves a code only the older guess calls a date as it was", () => {
    // What main showed: the older reading writes the code back for a code it cannot read.
    assert.equal(formatNumber(-1, "0.0d"), "0.0d");
  });

  it("leaves TEXT at #VALUE!", () => {
    assert.equal(formulaValue('=TEXT(-1,"yyyy-mm-dd")'), "#VALUE!");
  });
});

const baseSeed = Number(process.env["UNRENDERABLE_SEED"] ?? Date.now() % 1_000_000);
const CODES = ["yyyy-mm-dd", "m/d/yyyy", "h:mm:ss", "[h]:mm", "dddd, mmmm d", "yyyy-mm-dd;@"];

describe(`dates Excel has (seed ${baseSeed})`, () => {
  it("never show #####", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 2000 }).forEach(() => {
      const serial = Math.floor(random() * LAST_SERIAL * 86400) / 86400;
      const code = CODES[Math.floor(random() * CODES.length)] ?? "yyyy-mm-dd";
      assert.notEqual(formatNumber(serial, code), HIDDEN, `seed ${baseSeed}: ${serial} ${code}`);
    });
  });
});
