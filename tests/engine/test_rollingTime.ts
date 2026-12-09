// ROLLING over a duration ("7D") with dates, as pandas' rolling("7D", on=dates, closed=…). The pinned
// windows are pandas 3.0's; the generated checks hold for any dates; rerun with ROLLING_TIME_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { closedSide, durationMilliseconds, timeWindows } from "../../src/engine/functions/rolling-time-math.ts";
import { NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";
import type { CellValue } from "../../src/engine/types.ts";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const column = (values: CellValue[]): CellValue[][] => values.map((value) => [value]);
/** Dates in column A (a tie on the 2nd), values 1 to 6 in column B. */
const DATED = [
  ["2024-01-01", 1],
  ["2024-01-02", 2],
  ["2024-01-02", 3],
  ["2024-01-05", 4],
  ["2024-01-09", 5],
  ["2024-01-10", 6],
];

describe("durationMilliseconds", () => {
  it("reads pandas' fixed offsets, a number optional and possibly a decimal", () => {
    assert.equal(durationMilliseconds("7D"), 7 * DAY_MS);
    assert.equal(durationMilliseconds("106751D"), 106_751 * DAY_MS);
    assert.equal(durationMilliseconds("106752D"), null);
    assert.equal(durationMilliseconds("9223372036854.5ms"), 9_223_372_036_854.5);
    assert.equal(durationMilliseconds("9223372036854.774ms"), Number("9223372036854.774"));
    assert.equal(durationMilliseconds("9223372036854.775ms"), null);
    assert.equal(durationMilliseconds("999999999999999999999999999999D"), null);
    assert.equal(durationMilliseconds("D"), DAY_MS);
    assert.equal(durationMilliseconds("1.5D"), 36 * HOUR_MS);
    assert.equal(durationMilliseconds("90MIN"), durationMilliseconds("90min"));
    assert.equal(durationMilliseconds("7 D"), 7 * DAY_MS);
    assert.equal(durationMilliseconds("1500us"), 1.5);
    assert.equal(durationMilliseconds("2NS"), 2e-6);
    ["1H", "1S", "1MS", "1M", "1d1H", "1W"].forEach((text) => assert.equal(durationMilliseconds(text), null, text));
    assert.equal(durationMilliseconds("12h"), 12 * HOUR_MS);
    assert.equal(durationMilliseconds("1D12h"), 36 * HOUR_MS);
    assert.equal(durationMilliseconds("90min"), 90 * 60_000);
    assert.equal(durationMilliseconds("10s"), 10_000);
    assert.equal(durationMilliseconds("250ms"), 250);
    assert.equal(durationMilliseconds("7d"), 7 * DAY_MS);
    assert.equal(durationMilliseconds("0.0001ms"), 0.0001);
  });

  it("refuses what pandas refuses, nothing, other text, and a duration not past zero", () => {
    ["", "W", "1W", "12H", "30T", "MS", "7", "x7D", "7Dx", "0D", "-1D", "0ms"].forEach((text) => assert.equal(durationMilliseconds(text), null, text));
  });
});

describe("closedSide", () => {
  it("names pandas' four sides in any letter case, and nothing else", () => {
    assert.equal(closedSide("right"), "right");
    assert.equal(closedSide("Both"), "both");
    assert.equal(closedSide("NEITHER"), "neither");
    assert.equal(closedSide("center"), null);
    assert.equal(closedSide(""), null);
  });
});

describe("timeWindows", () => {
  it("covers the points up to each one within the duration, a tie after it left out", () => {
    assert.deepEqual(timeWindows([1, 2, 2, 5], 3 * DAY_MS, "right", 1), [
      { start: 0, end: 1 },
      { start: 0, end: 2 },
      { start: 0, end: 3 },
      { start: 3, end: 4 },
    ]);
    assert.deepEqual(timeWindows([1, 2, 2, 5], 3 * DAY_MS, "left", 1), [null, { start: 0, end: 1 }, { start: 0, end: 1 }, { start: 1, end: 3 }]);
    const windows = timeWindows([1, 2, 2, 5], 3 * DAY_MS, "left", 0);
    assert.deepEqual(Array.isArray(windows) ? windows[0] : undefined, { start: 0, end: 0 });
  });

  it("reads falling dates backwards, and refuses dates that rise and fall, or a min_periods not a whole number from 0", () => {
    assert.deepEqual(timeWindows([5, 2, 1], 3 * DAY_MS, "right", 1), [
      { start: 0, end: 1 },
      { start: 1, end: 2 },
      { start: 1, end: 3 },
    ]);
    assert.equal(timeWindows([1, 3, 2], DAY_MS, "right", 1), VALUE_ERROR);
    assert.equal(timeWindows([1, 2], DAY_MS, "right", -1), NUM_ERROR);
    assert.equal(timeWindows([1, 2], DAY_MS, "right", 0.5), NUM_ERROR);
    assert.deepEqual(timeWindows([], DAY_MS, "right", 1), []);
  });
});

/** ROLLING's 3-day SUM over DATED, the arguments after the function as written. */
const rolling = (rest: string): CellValue[][] => spilledBeside(`=ROLLING(B1:B6,"3D",SUM${rest})`, DATED);

describe("ROLLING over a duration", () => {
  it("answers pandas' rolling('3D', on=dates) for each closed side and min_periods", () => {
    assert.deepEqual(rolling(",,A1:A6"), column([1, 3, 6, 4, 5, 11]));
    assert.deepEqual(rolling(',,A1:A6,"left"'), column(["#N/A", 1, 1, 5, "#N/A", 5]));
    assert.deepEqual(rolling(',,A1:A6,"both"'), column([1, 3, 6, 9, 5, 11]));
    assert.deepEqual(rolling(',,A1:A6,"neither"'), column(["#N/A", 1, 1, "#N/A", "#N/A", 5]));
    assert.deepEqual(rolling(",2,A1:A6"), column(["#N/A", 3, 6, "#N/A", "#N/A", 11]));
    assert.deepEqual(rolling(',0,A1:A6,"left"'), column([0, 1, 1, 5, 0, 5]));
    assert.deepEqual(spilledBeside('=ROLLING(B1:B6,"3D",LAMBDA(w,ISBLANK(w)),0,A1:A6,"left")', DATED)[0], [true]);
  });

  it("takes hours, a LAMBDA, and a row of values with a row of dates", () => {
    assert.deepEqual(spilledBeside('=ROLLING(B1:B6,"36h",COUNT,,A1:A6)', DATED), column([1, 2, 3, 1, 1, 2]));
    assert.deepEqual(spilledBeside('=ROLLING(B1:B6,"7D",LAMBDA(w,MAX(w)-MIN(w)),,A1:A6)', DATED), column([0, 1, 2, 3, 1, 2]));
    assert.deepEqual(spilledBeside('=ROLLING({1,2,3},"2D",SUM,,{10,11,13})', [[""]]), [[1, 3, 3]]);
    assert.deepEqual(spilledBeside('=ROLLING({10;20;30},"0.0001ms",SUM,,{45000;45000;45001})', [[""]]), column([10, 30, 30]));
  });

  it("refuses a duration without dates, dates with a count window or a text pandas would not read, dates of another length or shape, dates that rise and fall, and an unknown side", () => {
    assert.equal(spilledBeside('=ROLLING(B1:B6,"3D",SUM)', DATED)[0]?.[0], "#VALUE!");
    assert.equal(spilledBeside('=ROLLING(B1:B6,"3D",SUM,,A1:A5)', DATED)[0]?.[0], "#VALUE!");
    assert.equal(spilledBeside('=ROLLING(B1:B6,"3D",SUM,,{1,2,3,4,5,6})', DATED)[0]?.[0], "#VALUE!");
    assert.equal(formulaValue('=ROLLING({1;2;3},"3D",SUM,,{1;3;2})'), "#VALUE!");
    assert.equal(formulaValue('=ROLLING({1;2;3},"3D",SUM,,{1;2;3},"center")'), "#VALUE!");
    assert.equal(formulaValue('=ROLLING({1;2;3},"1W",SUM)'), "#VALUE!");
    assert.equal(formulaValue('=ROLLING({1;2;3},"1W",SUM,,{1;2;3})'), "#ERROR!");
    assert.equal(formulaValue("=ROLLING({1;2;3},2,SUM,,{1;2;3})"), "#ERROR!");
    assert.equal(formulaValue('=ROLLING({1;2;3},2,SUM,,{1;2;3},"right")'), "#ERROR!");
    assert.equal(formulaValue('=ROLLING({1;2;3},"3D",SUM,0.5,{1;2;3})'), "#NUM!");
    assert.equal(formulaValue('=ROLLING({1;2;3},"3D",NOPE,,{1;2;3})'), "#VALUE!");
    assert.equal(
      spilledBeside('=ROLLING(B1:B2,"3D",SUM,,A1:A2)', [
        ["", 1],
        ["2024-01-02", 2],
      ])[0]?.[0],
      "#VALUE!",
    );
  });

  it("keeps a count window as it was, a number written as text included", () => {
    assert.deepEqual(spilledBeside('=ROLLING(B1:B6,"2",SUM)', DATED), column(["#N/A", 3, 5, 7, 9, 11]));
    assert.equal(formulaValue("=ROLLING({1,2,3},0,SUM)"), "#NUM!");
  });
});

const baseSeed = Number(process.env["ROLLING_TIME_SEED"] ?? Date.now() % 1_000_000);
const CASES = 150;
const MAX_LENGTH = 12;
const VALUE_RANGE = 100;

describe(`for any daily series (seed ${baseSeed})`, () => {
  it("a window of k days over one point a day is a count window of k points, the min_periods given", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const length = 1 + Math.floor(random() * MAX_LENGTH);
      const rows = Array.from({ length }, (_, day) => [45000 + day, Math.round(random() * VALUE_RANGE)]);
      const window = 1 + Math.floor(random() * length);
      const minPeriods = Math.floor(random() * (window + 1));
      const counted = spilledBeside(`=ROLLING(B1:B${length},${window},SUM,${minPeriods})`, rows);
      const timed = spilledBeside(`=ROLLING(B1:B${length},"${window}D",SUM,${minPeriods},A1:A${length})`, rows);
      assert.deepEqual(timed, counted, `seed ${baseSeed}: ${JSON.stringify(rows)} window ${window} min_periods ${minPeriods}`);
    });
  });
});
