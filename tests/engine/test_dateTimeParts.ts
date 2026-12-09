// DATE and TIME follow Excel's rules for their parts (Microsoft's DATE and TIME pages): parts are
// truncated, a year from 0 through 1899 has 1900 added, a year below 0 or from 10000 on is #NUM!,
// a time part above 32767 or a time below 0 is #NUM!, and text that is no number is #VALUE!.
// A failure in the generated check prints the seed; rerun one with DATE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { dateSerialOf, timeFractionOf } from "../../src/engine/dateTimeParts.ts";
import { serialFromCivil } from "../../src/engine/serialCalendar.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const serialOf = (year: number, month: number, day: number): number => serialFromCivil(year, month, day);
/** Excel's DATE: the serial of the month's first plus the days after it, so a day past February 1900's
 *  end counts the 1900-02-29 that the real calendar lacks (DATE(1900,2,44) is 75, not 76). */
const excelDateSerial = (year: number, month: number, day: number): number => serialFromCivil(year, month, 1) + day - 1;

describe("dateSerialOf", () => {
  it("adds 1900 to a year from 0 through 1899", () => {
    assert.equal(dateSerialOf(100, 1, 1), serialOf(2000, 1, 1));
    assert.equal(dateSerialOf(0, 1, 1), serialOf(1900, 1, 1));
    assert.equal(dateSerialOf(1899, 12, 31), serialOf(3799, 12, 31));
  });

  it("is #NUM! for a year below 0 or from 10000 on, or a day past 9999-12-31", () => {
    assert.equal(dateSerialOf(-1, 1, 1), NUM_ERROR);
    assert.equal(dateSerialOf(10000, 1, 1), NUM_ERROR);
    assert.equal(dateSerialOf(9999, 13, 1), NUM_ERROR);
    assert.equal(dateSerialOf(9999, 12, 31), serialOf(9999, 12, 31));
  });

  it("is #NUM! for a day before serial 0 or a month too far out, and reads a day too far out as 32767", () => {
    assert.equal(dateSerialOf(1900, 1, -5), NUM_ERROR);
    assert.equal(dateSerialOf(2020, 1, 1e9), dateSerialOf(2020, 1, 32767));
    assert.equal(dateSerialOf(2020, -1e9, 1), NUM_ERROR);
    assert.equal(dateSerialOf(9999, 12, 32), NUM_ERROR);
  });

  it("truncates each part and rolls a month or day past its end over", () => {
    assert.equal(dateSerialOf(2020.9, 1.9, 1.9), serialOf(2020, 1, 1));
    assert.equal(dateSerialOf(2020, 13, 1), serialOf(2021, 1, 1));
    assert.equal(dateSerialOf(2020, 0, 0), serialOf(2019, 11, 30));
  });

  it("counts Excel's 1900-02-29 when a day rolls across February 1900 (Excel answers DATE(1900,3,0) with 60)", () => {
    assert.equal(dateSerialOf(1900, 3, 0), 60);
    assert.equal(dateSerialOf(1900, 2, 44), 75);
    assert.equal(dateSerialOf(1900, 1, 60), 60);
    assert.equal(dateSerialOf(1900, 1, 61), 61);
  });
});

describe("timeFractionOf", () => {
  it("is the fraction of a day, past 24 hours wrapping round", () => {
    assert.equal(timeFractionOf(12, 30, 0), 0.5208333333333334);
    assert.equal(timeFractionOf(25, 0, 0), 1 / 24);
    assert.equal(timeFractionOf(1, -1, 0), 59 / 1440);
    assert.equal(timeFractionOf(0, 750, 0), timeFractionOf(12, 30, 0));
  });

  it("truncates each part", () => {
    assert.equal(timeFractionOf(1.9, 0, 0), 1 / 24);
    assert.equal(timeFractionOf(0, 0, 59.9), 59 / 86400);
  });

  it("is #NUM! for a part above 32767 or a time below 0", () => {
    assert.equal(timeFractionOf(32768, 0, 0), NUM_ERROR);
    assert.equal(timeFractionOf(0, 32768, 0), NUM_ERROR);
    assert.equal(timeFractionOf(-1, 0, 0), NUM_ERROR);
    assert.equal(timeFractionOf(0, -1, 0), NUM_ERROR);
    assert.equal(timeFractionOf(32767, 0, 0), (32767 % 24) / 24);
  });
});

describe("DATE and TIME through the engine", () => {
  it("answers #VALUE! for text that is no number, and an argument's error", () => {
    assert.equal(formulaValue('=DATE("x",1,1)'), "#VALUE!");
    assert.equal(formulaValue('=TIME("x",0,0)'), "#VALUE!");
    assert.equal(formulaValue("=DATE(1/0,1,1)"), "#DIV/0!");
    assert.equal(formulaValue('=DATE("2020",1,1)'), "01/01/2020");
  });

  it("answers Excel's #NUM!", () => {
    assert.equal(formulaValue("=DATE(-1,1,1)"), "#NUM!");
    assert.equal(formulaValue("=TIME(-1,0,0)"), "#NUM!");
  });

  it("adds a time to a date", () => {
    assert.equal(formulaValue("=DATE(2020,1,1)+TIME(6,0,0)"), serialOf(2020, 1, 1) + 0.25);
  });
});

const GENERATED_CASES = 2000;
const baseSeed = Number(process.env["DATE_SEED"] ?? Date.now() % 1_000_000);

describe("dateSerialOf over generated whole parts from 1900 on", () => {
  it(`is Excel's serial (seed ${baseSeed})`, () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const year = 1900 + Math.floor(random() * 8000);
      const month = Math.floor(random() * 60) - 24;
      const day = Math.floor(random() * 100) - 40;
      const expected = excelDateSerial(year, month, day);
      const answer = dateSerialOf(year, month, day);
      assert.equal(answer, expected < 0 ? NUM_ERROR : expected, `seed ${baseSeed}: DATE(${year},${month},${day})`);
    });
  });
});
