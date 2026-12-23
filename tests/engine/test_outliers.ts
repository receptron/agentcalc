// ZSCORE and OUTLIERS: pandas' (s - s.mean()) / s.std() and the IQR or z-score fences. The pinned values
// are pandas 3.0's for the series below. The generated checks hold for any series; rerun with
// OUTLIERS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { outlierFlags, zScores } from "../../src/engine/functions/outliers-math.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const SERIES = [[1], [2], [3], [4], [100], [5], [-50], [6]];
const PANDAS_Z = [
  -0.190510144580442, -0.166318380189275, -0.142126615798108, -0.117934851406941, 2.20447453014512, -0.0937430870157732, -1.42429012852997, -0.069551322624606,
];
const TOLERANCE = 1e-12;

describe("ZSCORE", () => {
  it("answers pandas' z-scores with the sample standard deviation, along the series", () => {
    spilledBeside("=ZSCORE(A1:A8)", SERIES).forEach(([score], index) => assert.ok(Math.abs(Number(score) - (PANDAS_Z[index] ?? 0)) < TOLERANCE, `${index}`));
    const [pair = []] = spilledBeside("=ZSCORE({1,3})", [[""]]);
    [-Math.SQRT1_2, Math.SQRT1_2].forEach((expected, index) => assert.ok(Math.abs(Number(pair[index]) - expected) < TOLERANCE, `${index}`));
  });

  it("is #DIV/0! for each point of one value or of equal values, and refuses a blank or text", () => {
    assert.deepEqual(spilledBeside("=ZSCORE({5,5,5})", [[""]]), [["#DIV/0!", "#DIV/0!", "#DIV/0!"]]);
    assert.equal(formulaValue("=ZSCORE(7)"), "#DIV/0!");
    assert.equal(spilledBeside("=ZSCORE(A1:A2)", [[1], ["x"]])[0]?.[0], "#VALUE!");
  });
});

const spilledFlags = (formula: string): unknown[] => spilledBeside(formula, SERIES).flat();

describe("OUTLIERS", () => {
  it("flags values beyond the IQR fences by default, or beyond z standard deviations", () => {
    assert.deepEqual(spilledFlags("=OUTLIERS(A1:A8)"), [false, false, false, false, true, false, true, false]);
    assert.deepEqual(spilledFlags('=OUTLIERS(A1:A8,"ZScore",1.5)'), [false, false, false, false, true, false, false, false]);
    assert.deepEqual(spilledFlags('=OUTLIERS(A1:A8,"iqr",0)'), [true, false, false, false, true, false, true, true]);
    assert.deepEqual(spilledFlags('=OUTLIERS(A1:A8,"zscore")'), [false, false, false, false, false, false, false, false]);
  });

  it("answers #NUM! where the measure passes the largest number, as Excel answers an overflow", () => {
    const huge = [[1e308], [1e308], [-1e308]];
    assert.deepEqual(spilledBeside("=ZSCORE(A1:A3)", huge).flat(), ["#NUM!", "#NUM!", "#NUM!"]);
    assert.deepEqual(spilledBeside('=OUTLIERS(A1:A3,"zscore")', huge).flat(), ["#NUM!", "#NUM!", "#NUM!"]);
    assert.deepEqual(spilledBeside("=OUTLIERS(A1:A3)", huge).flat(), ["#NUM!", "#NUM!", "#NUM!"]);
  });

  it("refuses a negative threshold and a method that is not one, and passes errors on", () => {
    assert.equal(formulaValue("=OUTLIERS({1,2,3},,-1)"), "#NUM!");
    assert.equal(formulaValue('=OUTLIERS({1,2,3},"grubbs")'), "#VALUE!");
    assert.equal(formulaValue("=OUTLIERS({1,2,3},NA())"), "#N/A");
    assert.equal(spilledBeside("=OUTLIERS(A1:A2)", [[1], ["=1/0"]])[0]?.[0], "#DIV/0!");
  });
});

const baseSeed = Number(process.env["OUTLIERS_SEED"] ?? Date.now() % 1_000_000);
const CASES = 200;
const MAX_LENGTH = 15;
const SPREAD = 1000;

describe(`for any series (seed ${baseSeed})`, () => {
  it("z-scores sum to 0 with a sample variance of 1, and nothing inside the quartiles is an outlier", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const values = Array.from({ length: 2 + Math.floor(random() * MAX_LENGTH) }, () => Math.round((random() - 0.5) * SPREAD));
      const scores = zScores(values);
      const flags = outlierFlags(values, "iqr", 0);
      assert.ok(Array.isArray(flags));
      const sorted = values.toSorted((a, b) => a - b);
      const [low, high] = [sorted[Math.ceil((values.length - 1) / 4)] ?? 0, sorted[Math.floor((3 * (values.length - 1)) / 4)] ?? 0];
      values.forEach((value, index) => {
        if (value >= low && value <= high) assert.equal(flags[index], false, `seed ${baseSeed}: ${values.join(",")}`);
      });
      if (scores.some((score) => typeof score !== "number")) return;
      const numbers = scores.map(Number);
      assert.ok(Math.abs(numbers.reduce((sum, score) => sum + score, 0)) < 1e-9, `seed ${baseSeed}`);
      assert.ok(Math.abs(numbers.reduce((sum, score) => sum + score * score, 0) / (values.length - 1) - 1) < 1e-9, `seed ${baseSeed}`);
    });
  });
});
