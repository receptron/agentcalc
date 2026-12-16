// A series function reading its series through `cellLineArg` reads a calculation failing with #N/A as a written NA():
// the function's own rule for a missing point, or for a later argument, then decides. Rerun the generated part with
// SERIES_NA_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { forTrials, pick } from "./seededRandom.ts";

const COLUMN = [3, 1, 4, 1, 5, 9, 2, 6];
const ANSWER_ROW = COLUMN.length;

/** The top-left cell `formula`'s answer spills to, beside a column of numbers in A1:A8. */
const firstAnswer = (formula: string): CellValue => {
  const data = [...COLUMN.map((v) => [{ v }]), [{ v: formula }]];
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  return sheet?.data[ANSWER_ROW]?.[0] ?? null;
};

/** The function called with `series` first and then `rest`, which may be empty. */
const call = (fn: string, series: string, rest: string): string => `=${fn}(${[series, rest].filter((part) => part !== "").join(",")})`;

// The issue's table: a written NA() and a calculated #N/A, with an argument after the series the function rejects.
const ISSUE_CASES: readonly [fn: string, rest: string, expected: CellValue][] = [
  ["ARIMA", "{1,0,0}", "#NUM!"],
  ["ARIMA.FILTER", "{1,0,0},{5,0.6,1.2}", "#NUM!"],
  ["STATESPACE.LEVEL", "", "#NUM!"],
  ["ETS", '"ANN"', "#VALUE!"],
  ["HOLTWINTERS", "", "#VALUE!"],
  ["THETA", "", "#VALUE!"],
  ["EWM", "0", "#NUM!"],
  ["RANKS", '"bad"', "#VALUE!"],
  ["SHIFT", '"x"', "#VALUE!"],
];

describe("a calculated #N/A as a series reads as a written NA()", () => {
  ISSUE_CASES.forEach(([fn, rest, expected]) => {
    it(`${call(fn, "NA()+1", rest)} answers ${String(expected)}, as ${call(fn, "NA()", rest)} does`, () => {
      assert.equal(firstAnswer(call(fn, "NA()", rest)), expected);
      assert.equal(firstAnswer(call(fn, "NA()+1", rest)), expected);
    });
  });
  it("a calculation failing with another error still answers that error", () => {
    assert.equal(firstAnswer(call("ETS", "1/0", '"ANN"')), "#DIV/0!");
    assert.equal(firstAnswer(call("SHIFT", "1/0", '"x"')), "#DIV/0!");
  });
});

const LATER_ARGUMENTS: Readonly<Record<string, readonly string[]>> = {
  ARIMA: ["{1,0,0}", "{0,0,0}", '"x"'],
  "ARIMA.FILTER": ["{1,0,0},{5,0.6,1.2}", '{1,0,0},"x"'],
  "STATESPACE.LEVEL": ["", "2", '"x"'],
  ETS: ['"ANN"', '"bad"', '"ANN",2'],
  HOLTWINTERS: ["", "2", '"x"'],
  THETA: ["", "2", '"x"'],
  EWM: ["0", "0.5", "2", '"x"'],
  RANKS: ["", '"bad"', '"min"'],
  SHIFT: ["1", '"x"', "-2"],
  CUT: ["2", '"x"', "{0,3,10}"],
  QCUT: ["2", '"x"'],
  GARCH: ["", '"x"'],
};
const NA_FAILURES = ["NA()+1", "NA()*2", "-NA()", 'NA()&""', "ABS(NA())"];
const TRIALS = 150;
const baseSeed = Number(process.env["SERIES_NA_SEED"] ?? Date.now() % 1_000_000);

describe(`every cellLineArg function reads a calculated #N/A as NA() (SERIES_NA_SEED=${baseSeed})`, () => {
  it("answers alike for the two, whatever the later arguments", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const fn = pick(random, Object.keys(LATER_ARGUMENTS));
      const rest = pick(random, LATER_ARGUMENTS[fn] ?? [""]);
      const failing = call(fn, pick(random, NA_FAILURES), rest);
      assert.deepEqual(firstAnswer(failing), firstAnswer(call(fn, "NA()", rest)), `${failing} (SERIES_NA_SEED=${baseSeed})`);
    });
  });
});
