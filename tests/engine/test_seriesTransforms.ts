// DIFF, PCTCHANGE and ROLLING: pandas' diff, pct_change and rolling. The pinned numbers are pandas 3.0's
// for the series below (NaN written #N/A, inf #DIV/0!). The generated checks hold for any series;
// rerun with SERIES_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { difference, percentChange, rollingWindows } from "../../src/engine/functions/series-transforms-math.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";
import type { CellValue } from "../../src/engine/types.ts";

const SERIES = [[1], [3], [6], [10], [0], [5]];
const column = (values: CellValue[]): CellValue[][] => values.map((value) => [value]);
const close = (actual: CellValue[][], expected: CellValue[][]): void => {
  assert.equal(actual.length, expected.length);
  actual.forEach((row, index) => {
    const [got] = row;
    const [want] = expected[index] ?? [];
    if (typeof got === "number" && typeof want === "number") assert.ok(Math.abs(got - want) < 1e-9, `${index}: ${got} vs ${want}`);
    else assert.deepEqual(got, want);
  });
};

describe("DIFF and PCTCHANGE", () => {
  it("answer pandas' diff and pct_change, #N/A where there is no point at the distance", () => {
    assert.deepEqual(spilledBeside("=DIFF(A1:A6)", SERIES), column(["#N/A", 2, 3, 4, -10, 5]));
    assert.deepEqual(spilledBeside("=DIFF(A1:A6,2)", SERIES), column(["#N/A", "#N/A", 5, 7, -6, -5]));
    assert.deepEqual(spilledBeside("=DIFF(A1:A6,-1)", SERIES), column([-2, -3, -4, 10, -5, "#N/A"]));
    assert.deepEqual(spilledBeside("=DIFF(A1:A6,0)", SERIES), column([0, 0, 0, 0, 0, 0]));
    assert.deepEqual(spilledBeside("=PCTCHANGE(A1:A3)", [[0], [0], [5]]), column(["#N/A", "#DIV/0!", "#DIV/0!"]));
    close(spilledBeside("=PCTCHANGE(A1:A6)", SERIES), column(["#N/A", 2, 1, 0.666666666666667, -1, "#DIV/0!"]));
  });

  it("lay a row's answers along the row, and give #N/A everywhere for a distance past the series", () => {
    assert.deepEqual(spilledBeside("=DIFF({1,4,9})", [[""]]), [["#N/A", 3, 5]]);
    assert.deepEqual(spilledBeside("=DIFF(A1:A3,5)", SERIES), column(["#N/A", "#N/A", "#N/A"]));
  });

  it("answer #NUM! for a change past the largest number, as Excel answers an overflow", () => {
    assert.deepEqual(spilledBeside("=DIFF({-1E308,1E308})", [[""]]), [["#N/A", "#NUM!"]]);
    assert.deepEqual(spilledBeside("=PCTCHANGE({1E-308,1E308})", [[""]]), [["#N/A", "#NUM!"]]);
    assert.deepEqual(spilledBeside("=ROLLING({1E308,1E308},2,SUM,1)", [[""]]), [[1e308, "#NUM!"]]);
  });

  it("refuse a fraction of a period, a blank or text in the series, and pass an error on", () => {
    assert.equal(formulaValue("=DIFF({1,2,3},0.5)"), "#NUM!");
    assert.equal(spilledBeside("=DIFF(A1:A3)", [[1], [""], [3]])[0]?.[0], "#VALUE!");
    assert.equal(spilledBeside("=PCTCHANGE(A1:A2)", [[1], ["x"]])[0]?.[0], "#VALUE!");
    assert.equal(spilledBeside("=DIFF(A1:A2)", [[1], ["=1/0"]])[0]?.[0], "#DIV/0!");
    assert.equal(formulaValue("=DIFF({1,2;3,4})"), "#VALUE!");
  });
});

describe("ROLLING", () => {
  it("answers pandas' rolling with a function's name, or a LAMBDA, over each window", () => {
    assert.deepEqual(spilledBeside("=ROLLING(A1:A6,3,SUM)", SERIES), column(["#N/A", "#N/A", 10, 19, 16, 15]));
    close(spilledBeside("=ROLLING(A1:A6,3,AVERAGE,1)", SERIES), column([1, 2, 3.33333333333333, 6.33333333333333, 5.33333333333333, 5]));
    close(spilledBeside("=ROLLING(A1:A6,3,STDEV)", SERIES), column(["#N/A", "#N/A", 2.51661147842358, 3.51188458428425, 5.03322295684717, 5]));
    assert.deepEqual(spilledBeside("=ROLLING(A1:A6,2,LAMBDA(w,MAX(w)-MIN(w)))", SERIES), column(["#N/A", 2, 3, 4, 10, 5]));
  });

  it("gives the function's own answer for a window, an error included", () => {
    assert.deepEqual(spilledBeside("=ROLLING(A1:A3,1,STDEV)", SERIES), column(["#DIV/0!", "#DIV/0!", "#DIV/0!"]));
  });

  it("refuses a window below 1 or a fraction, a min_periods past the window, and a function that is not one", () => {
    ["=ROLLING({1,2,3},0,SUM)", "=ROLLING({1,2,3},1.5,SUM)", "=ROLLING({1,2,3},2,SUM,3)", "=ROLLING({1,2,3},2,SUM,-1)"].forEach((formula) =>
      assert.equal(formulaValue(formula), "#NUM!", formula),
    );
    assert.equal(formulaValue("=ROLLING({1,2,3},2,NOPE)"), "#VALUE!");
    assert.equal(formulaValue("=ROLLING({1,2,3},2,LAMBDA(a,b,a))"), "#VALUE!");
  });
});

describe("rollingWindows", () => {
  it("spans each point's last window points, null where fewer than min_periods exist", () => {
    assert.deepEqual(rollingWindows(3, 2, 2), [null, { start: 0, end: 2 }, { start: 1, end: 3 }]);
    assert.deepEqual(rollingWindows(2, 5, 0), [
      { start: 0, end: 1 },
      { start: 0, end: 2 },
    ]);
    assert.deepEqual(rollingWindows(0, 1, 1), []);
  });
});

const baseSeed = Number(process.env["SERIES_SEED"] ?? Date.now() % 1_000_000);
const CASES = 200;
const MAX_LENGTH = 12;
const VALUE_RANGE = 100;

describe(`for any series (seed ${baseSeed})`, () => {
  it("a point is the first plus the differences up to it, and a change is the difference over the point before", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const values = Array.from({ length: 1 + Math.floor(random() * MAX_LENGTH) }, () => Math.round((random() - 0.5) * VALUE_RANGE) + 0);
      const diffs = difference(values, 1);
      const changes = percentChange(values, 1);
      assert.ok(Array.isArray(diffs) && Array.isArray(changes));
      const rebuilt = diffs.slice(1).reduce<number[]>((points, diff) => points.concat((points.at(-1) ?? 0) + Number(diff)), [values[0] ?? 0]);
      assert.deepEqual(rebuilt, values, `seed ${baseSeed}: ${values.join(",")}`);
      changes.slice(1).forEach((change, index) => {
        const earlier = values[index] ?? 0;
        if (earlier === 0) assert.equal(String(change), "#DIV/0!");
        else assert.ok(Math.abs(Number(change) - Number(diffs[index + 1]) / earlier) < 1e-12, `seed ${baseSeed}: ${values.join(",")}`);
      });
    });
  });

  it("a rolling sum is the difference of running totals, and a window of 1 is the series", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: CASES / 4 }).forEach(() => {
      const values = Array.from({ length: 1 + Math.floor(random() * MAX_LENGTH) }, () => Math.round(random() * VALUE_RANGE));
      const window = 1 + Math.floor(random() * values.length);
      const rows = values.map((value) => [value]);
      const range = `A1:A${values.length}`;
      const totals = values.reduce<number[]>((running, value) => running.concat((running.at(-1) ?? 0) + value), [0]);
      const expected = values.map((_, index) => (index + 1 < window ? "#N/A" : (totals[index + 1] ?? 0) - (totals[index + 1 - window] ?? 0)));
      assert.deepEqual(spilledBeside(`=ROLLING(${range},${window},SUM)`, rows), column(expected), `seed ${baseSeed}: ${values.join(",")} window ${window}`);
      assert.deepEqual(spilledBeside(`=ROLLING(${range},1,SUM)`, rows), rows);
    });
  });
});
