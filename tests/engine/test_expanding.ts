// CUMMAX, CUMMIN, EXPANDING and ROLLING2, each rule both ways, and properties that hold for any
// series. Rerun a generated case with EXPANDING_SEED=<seed>.
//
// The expected values come from pandas 3.0.5:
//   python3 -c "import pandas as pd; s=pd.Series([3,1,4,1,5,9,2,6.]); s2=pd.Series([1,3,2,5,4,7,6,8.])
//     print(s.cummax().tolist(), s.cummin().tolist()); print(s.expanding().mean().tolist())
//     print(s.rolling(4).corr(s2).tolist()); print(s.rolling(4).cov(s2).tolist()); print(s.expanding(3).sum().tolist())"
// prints [3, 3, 4, 4, 5, 9, 9, 9] [3, 1, 1, 1, 1, 1, 1, 1] / [3.0, 2.0, 2.6666666666666665, 2.25, 2.8,
// 3.8333333333333335, 3.5714285714285716, 3.875] / [nan, nan, nan, -0.7481900559272088, -0.31311214554257477,
// 0.5088760022562893, 0.46697378526961464, 0.3718678720805472] / [nan, nan, nan, -1.9166666666666665,
// -0.8333333333333333, 3.5, 2.1666666666666665, 1.8333333333333333] / [nan, nan, 8, 9, 14, 23, 25, 31].
// NaN is #N/A here.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cumulativeMax, cumulativeMin } from "../../src/engine/functions/series-fill-math.ts";
import { expandingWindows } from "../../src/engine/functions/series-transforms-math.ts";
import { alongWindows } from "../../src/engine/functions/series-transforms.ts";
import { NA_ERROR, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { closeToPandas } from "./pandasReference.ts";
import { seededRandom } from "./seededRandom.ts";

const S = [3, 1, 4, 1, 5, 9, 2, 6];
const S2 = [1, 3, 2, 5, 4, 7, 6, 8];
const PAIRED = S.map((value, row): StoredCellValue[] => [value, S2[row] ?? 0]);
const column = (values: readonly StoredCellValue[]): StoredCellValue[][] => values.map((value) => [value]);
const flat = (rows: CellValue[][]): CellValue[] => rows.map((row) => row[0] ?? "");

/** Each answer is pandas' number, or "#N/A" exactly. */
function matches(answers: CellValue[], expected: readonly (number | string)[]): void {
  assert.equal(answers.length, expected.length, JSON.stringify(answers));
  expected.forEach((want, point) => {
    const actual = answers[point];
    const same = typeof want === "number" ? typeof actual === "number" && closeToPandas(actual, want) : actual === want;
    assert.ok(same, `point ${point}: ${String(actual)} vs ${want}`);
  });
}

describe("CUMMAX and CUMMIN", () => {
  it("answer pandas' running maximum and minimum, laid out as the series", () => {
    assert.deepEqual(flat(spilledBeside("=CUMMAX(A1:A8)", column(S))), [3, 3, 4, 4, 5, 9, 9, 9]);
    assert.deepEqual(flat(spilledBeside("=CUMMIN(A1:A8)", column(S))), [3, 1, 1, 1, 1, 1, 1, 1]);
    assert.deepEqual(spilledBeside("=CUMMAX({2,-1,5})", [[""]]), [[2, 2, 5]]);
  });

  it("read a series as CUMSUM does: text that is a number counts, a blank or other text is #VALUE!, an error is the answer", () => {
    assert.deepEqual(spilledBeside('=CUMMAX({"2",1})', [[""]]), [[2, 2]]);
    assert.deepEqual(spilledBeside("=CUMMAX(A1:A3)", column([1, "", 3])), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside("=CUMMIN(A1:A3)", column([1, "x", 3])), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside("=CUMMAX({1,#DIV/0!})", [[""]]), [["#DIV/0!"]]);
    assert.deepEqual(cumulativeMax([]), []);
    assert.deepEqual(cumulativeMin([-0.5]), [-0.5]);
  });
});

describe("EXPANDING", () => {
  it("answers pandas' expanding().agg: min_periods 1 unless given", () => {
    matches(flat(spilledBeside("=EXPANDING(A1:A8,AVERAGE)", column(S))), [3, 2, 2.6666666666666665, 2.25, 2.8, 3.8333333333333335, 3.5714285714285716, 3.875]);
    matches(flat(spilledBeside("=EXPANDING(A1:A8,SUM,3)", column(S))), ["#N/A", "#N/A", 8, 9, 14, 23, 25, 31]);
    matches(flat(spilledBeside("=EXPANDING(A1:A8,LAMBDA(w,MAX(w)-MIN(w)))", column(S))), [0, 2, 3, 3, 4, 8, 8, 8]);
  });

  it("is #N/A at every point for min_periods past the length, and #NUM! for a fraction or a negative", () => {
    assert.deepEqual(flat(spilledBeside("=EXPANDING(A1:A3,SUM,4)", column([1, 2, 3]))), ["#N/A", "#N/A", "#N/A"]);
    assert.deepEqual(spilledBeside("=EXPANDING(A1:A3,SUM,1.5)", column([1, 2, 3])), [["#NUM!"]]);
    assert.deepEqual(spilledBeside("=EXPANDING(A1:A3,SUM,-1)", column([1, 2, 3])), [["#NUM!"]]);
    assert.deepEqual(expandingWindows(2, 0), [
      { start: 0, end: 1 },
      { start: 0, end: 2 },
    ]);
    assert.deepEqual(expandingWindows(2, Number.NaN), NUM_ERROR);
  });

  it("is #N/A for a point with no window, and #NUM! for an answer past the largest number", () => {
    const windows = [null, { start: 0, end: 2 }];
    assert.deepEqual(
      alongWindows({ values: [1, 2], isRow: true }, windows, () => Number.POSITIVE_INFINITY),
      [[NA_ERROR, NUM_ERROR]],
    );
  });

  it("answers what the function answers over a window, and refuses a function it cannot call", () => {
    assert.deepEqual(flat(spilledBeside("=EXPANDING(A1:A3,STDEV)", column([1, 2, 4]))).slice(0, 1), ["#DIV/0!"]);
    assert.deepEqual(spilledBeside("=EXPANDING(A1:A3,IF)", column([1, 2, 3])), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside("=EXPANDING(A1:A3,LAMBDA(a,b,a))", column([1, 2, 3])), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside("=EXPANDING(A1:A3,SUM)", column([1, "", 3])), [["#VALUE!"]]);
  });
});

describe("ROLLING2", () => {
  it("answers pandas' rolling(window).corr(other) and .cov(other)", () => {
    const corr = [-0.7481900559272088, -0.31311214554257477, 0.5088760022562893, 0.46697378526961464, 0.3718678720805472];
    matches(flat(spilledBeside("=ROLLING2(A1:A8,B1:B8,4,CORREL)", PAIRED)), ["#N/A", "#N/A", "#N/A", ...corr]);
    const cov = [-1.9166666666666665, -0.8333333333333333, 3.5, 2.1666666666666665, 1.8333333333333333];
    matches(flat(spilledBeside("=ROLLING2(A1:A8,B1:B8,4,COVARIANCE.S)", PAIRED)).slice(3), cov);
  });

  it("takes min_periods, a LAMBDA of two parameters, and a window longer than the series", () => {
    matches(flat(spilledBeside("=ROLLING2(A1:A3,B1:B3,2,LAMBDA(x,y,SUM(x)-SUM(y)),1)", PAIRED.slice(0, 3))), [2, 0, 0]);
    assert.deepEqual(flat(spilledBeside("=ROLLING2(A1:A3,B1:B3,5,CORREL)", PAIRED.slice(0, 3))), ["#N/A", "#N/A", "#N/A"]);
    assert.deepEqual(flat(spilledBeside("=ROLLING2(A1:A3,B1:B3,3,CORREL,1)", PAIRED.slice(0, 3))).slice(0, 1), ["#DIV/0!"]);
  });

  it("refuses series of different lengths, a blank or text, a bad window and a function of the wrong arity", () => {
    assert.deepEqual(spilledBeside("=ROLLING2(A1:A3,B1:B2,2,CORREL)", PAIRED.slice(0, 3)), [["#N/A"]]);
    assert.deepEqual(
      spilledBeside("=ROLLING2(A1:A3,B1:B3,2,CORREL)", [
        [1, 2],
        [2, ""],
        [3, 4],
      ]),
      [["#VALUE!"]],
    );
    assert.deepEqual(spilledBeside("=ROLLING2(A1:A3,B1:B3,0,CORREL)", PAIRED.slice(0, 3)), [["#NUM!"]]);
    assert.deepEqual(spilledBeside("=ROLLING2(A1:A3,B1:B3,2,CORREL,3)", PAIRED.slice(0, 3)), [["#NUM!"]]);
    assert.deepEqual(flat(spilledBeside("=ROLLING2(A1:A3,B1:B3,2,SUM)", PAIRED.slice(0, 3))), ["#N/A", 8, 10]);
    assert.deepEqual(spilledBeside("=ROLLING2(A1:A3,B1:B3,2,ABS)", PAIRED.slice(0, 3)), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside("=ROLLING2(A1:A3,B1:B3,2,LAMBDA(x,x))", PAIRED.slice(0, 3)), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside("=ROLLING2({1,#DIV/0!},{1,2},2,CORREL)", [[""]]), [["#DIV/0!"]]);
  });

  it("gives the function the first series' window first, and lays its answer out as the first series", () => {
    matches(spilledBeside("=ROLLING2({1,2,4},{2,4,8},2,SLOPE)", [[""]])[0] ?? [], ["#N/A", 0.5, 0.5]);
  });
});

const baseSeed = Number(process.env["EXPANDING_SEED"] ?? Date.now() % 1_000_000);
const CASES = 100;
const LONGEST = 12;
const FUNCTIONS = ["SUM", "AVERAGE", "MAX", "MIN", "MEDIAN", "STDEV"];

const series = (random: () => number, length: number): number[] => Array.from({ length }, () => Math.round(random() * 200 - 100) / 4);
const columnOf = (values: number[]): string => `{${values.join(";")}}`;
const answer = (formula: string): CellValue[] => flat(spilledBeside(formula, [[""]]));

describe(`for generated series (seed ${baseSeed})`, () => {
  it("EXPANDING is ROLLING with the series' length as the window, at any min_periods up to it", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const values = series(random, 1 + Math.floor(random() * LONGEST));
      const name = FUNCTIONS[Math.floor(random() * FUNCTIONS.length)] ?? "SUM";
      const minPeriods = Math.floor(random() * (values.length + 1));
      const expanding = spilledBeside(`=EXPANDING(${columnOf(values)},${name},${minPeriods})`, [[""]]);
      const rolling = spilledBeside(`=ROLLING(${columnOf(values)},${values.length},${name},${minPeriods})`, [[""]]);
      assert.deepEqual(expanding, rolling, `seed ${baseSeed}: ${name} ${minPeriods} ${JSON.stringify(values)}`);
    });
  });

  it("CUMMAX and CUMMIN are EXPANDING with MAX and MIN", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: CASES }).forEach(() => {
      const values = series(random, 1 + Math.floor(random() * LONGEST));
      assert.deepEqual(answer(`=CUMMAX(${columnOf(values)})`), answer(`=EXPANDING(${columnOf(values)},MAX)`), `seed ${baseSeed}`);
      assert.deepEqual(answer(`=CUMMIN(${columnOf(values)})`), answer(`=EXPANDING(${columnOf(values)},MIN)`), `seed ${baseSeed}`);
    });
  });

  it("ROLLING2 with CORREL is symmetric in its two series", () => {
    const random = seededRandom(baseSeed + 2);
    Array.from({ length: CASES }).forEach(() => {
      const length = 2 + Math.floor(random() * LONGEST);
      const [left, right] = [series(random, length), series(random, length)];
      const window = 2 + Math.floor(random() * length);
      const forward = flat(spilledBeside(`=ROLLING2(${columnOf(left)},${columnOf(right)},${window},CORREL)`, [[""]]));
      const backward = flat(spilledBeside(`=ROLLING2(${columnOf(right)},${columnOf(left)},${window},CORREL)`, [[""]]));
      forward.forEach((value, point) => {
        const other = backward[point];
        const same = typeof value === "number" && typeof other === "number" ? closeToPandas(value, other) : value === other;
        assert.ok(same, `seed ${baseSeed}: point ${point} ${String(value)} vs ${String(other)}`);
      });
    });
  });
});
