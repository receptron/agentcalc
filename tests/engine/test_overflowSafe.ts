// A statistic of values near the largest number answers its finite value where its own arithmetic
// overflows. The generated check scales small values up near the largest number and compares each
// statistic with that of the small values, scaled back by its degree. Rerun with SCALE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { overflowSafe } from "../../src/engine/functions/overflowSafe.ts";
import { DIV_ZERO_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);

describe("overflowSafe", () => {
  it("returns a finite answer or an error exactly as the statistic gives it", () => {
    const calls: number[][] = [];
    const counted = overflowSafe((values: number[]) => {
      calls.push(values);
      return sum(values) / values.length;
    }, 1);
    assert.equal(counted([1, 2, 4]), 7 / 3);
    assert.equal(calls.length, 1);
    assert.equal(overflowSafe(() => DIV_ZERO_ERROR, 1)([1e308, 1e308]), DIV_ZERO_ERROR);
  });

  it("recalculates an Infinity or NaN over the values divided by their largest magnitude", () => {
    assert.equal(overflowSafe((values: number[]) => sum(values) / values.length, 1)([1e308, 1e308]), 1e308);
    assert.equal(overflowSafe((values: number[]) => sum(values.map((value) => value * value)) / 4, 2)([1e154, -1e154, 0]), 5e307);
    assert.equal(overflowSafe((values: number[]) => (sum(values) - sum(values)) / 1, 0)([1e308, 1e308]), 0);
  });

  it("leaves an answer that is too large for a number non-finite", () => {
    assert.equal(overflowSafe(sum, 1)([1e308, 1e308]), Number.POSITIVE_INFINITY);
    assert.equal(overflowSafe((values: number[]) => sum(values) * 0 + Number.NaN, 1)([0, 0]), Number.NaN);
  });
});

describe("a statistic near the largest number", () => {
  it("is its finite value, where it was #NUM!", () => {
    const cases: [string, number][] = [
      ["=AVERAGE(1E308,1E308)", 1e308],
      ["=AVERAGEA(1E308,1E308)", 1e308],
      ["=MEDIAN(1E308,1E308)", 1e308],
      ["=STDEV(1E308,-1E308)", Math.SQRT2 * 1e308],
      ["=STDEV.P(1E308,-1E308)", 1e308],
      ["=STDEVA(1E308,-1E308)", Math.SQRT2 * 1e308],
      ["=VAR(1E154,-1E154,0)", 1e308],
      ["=AVEDEV(1E308,1E308)", 0],
      ["=DEVSQ(1E308,1E308)", 0],
      ["=TRIMMEAN({1E308,1E308,1E308,1E308},0.5)", 1e308],
    ];
    cases.forEach(([formula, expected]) => {
      const answer = formulaValue(formula);
      assert.equal(typeof answer, "number", formula);
      assert.ok(Math.abs(Number(answer) - expected) <= expected * 1e-15, `${formula}: ${String(answer)}`);
    });
  });

  it("is the shape of the values, where SKEW and KURT answered 0 or a wrong value", () => {
    assert.equal(formulaValue("=SKEW(1E308,-1E308,1E308)"), formulaValue("=SKEW(1,-1,1)"));
    assert.equal(formulaValue("=KURT(1E308,-1E308,1E308,0)"), formulaValue("=KURT(1,-1,1,0)"));
    assert.equal(formulaValue("=SKEW.P(1E308,-1E308,1E308)"), formulaValue("=SKEW.P(1,-1,1)"));
  });

  it("averages under a condition", () => {
    const rows: (string | number)[][] = [
      [1e308, "a"],
      [1e308, "a"],
      [5, "b"],
    ];
    assert.equal(valueBelow(rows, '=AVERAGEIF(B1:B3,"a",A1:A3)'), 1e308);
    assert.equal(valueBelow(rows, '=AVERAGEIFS(A1:A3,B1:B3,"a")'), 1e308);
  });

  it("is still #NUM! where the statistic itself is too large for a number", () => {
    assert.equal(formulaValue("=VAR(1E200,-1E200)"), "#NUM!");
    assert.equal(formulaValue("=DEVSQ(1E200,-1E200)"), "#NUM!");
  });
});

const STATISTICS: [string, 0 | 1 | 2, string][] = [
  ["AVERAGE", 1, ""],
  ["AVERAGEA", 1, ""],
  ["MEDIAN", 1, ""],
  ["STDEV.S", 1, ""],
  ["STDEV.P", 1, ""],
  ["STDEVA", 1, ""],
  ["STDEVPA", 1, ""],
  ["VAR.S", 2, ""],
  ["VAR.P", 2, ""],
  ["VARA", 2, ""],
  ["VARPA", 2, ""],
  ["AVEDEV", 1, ""],
  ["DEVSQ", 2, ""],
  ["SKEW", 0, ""],
  ["SKEW.P", 0, ""],
  ["KURT", 0, ""],
  ["TRIMMEAN", 1, ",0.2"],
];
// A variance grows with the square of the scale, so its scales sit around the root of the largest
// number, where some answers are finite and some are past it.
const SCALES_BY_DEGREE: Record<0 | 1 | 2, number[]> = {
  0: [1e300, 1e305, 1e307, 1.5e308],
  1: [1e300, 1e305, 1e307, 1.5e308],
  2: [1e150, 1e153, 1e154, 1.3e154],
};
const LARGEST_SMALL_VALUE = 1;
const MOST_EXTRA_VALUES = 5;
const LEAST_VALUES = 4;
const HUNDREDTHS = 100;
const RELATIVE_TOLERANCE = 1e-9;
const GENERATED_CASES = 200;
const baseSeed = Number(process.env.SCALE_SEED ?? Date.now() % 1_000_000);

/** Whether `answer` is `expected`, or #NUM! where `expected` is past the largest number. */
function matchesScaled(answer: unknown, expected: number, scale: number, degree: number): boolean {
  if (!Number.isFinite(expected)) return answer === "#NUM!";
  const unit = scale ** degree;
  return typeof answer === "number" && Math.abs(answer - expected) <= RELATIVE_TOLERANCE * Math.max(Math.abs(expected), Number.isFinite(unit) ? unit : 0);
}

describe(`a statistic of values scaled up is that of the small values, scaled back (seed ${baseSeed})`, () => {
  it("for generated values and scales near the largest number", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const [name, degree, extra] = pick(random, STATISTICS);
      const count = LEAST_VALUES + Math.floor(random() * MOST_EXTRA_VALUES);
      const small = Array.from({ length: count }, () => Math.round((random() * 2 - 1) * LARGEST_SMALL_VALUE * HUNDREDTHS) / HUNDREDTHS);
      const scale = pick(random, SCALES_BY_DEGREE[degree]);
      const reference = formulaValue(`=${name}({${small.join(",")}}${extra})`);
      if (typeof reference !== "number") return;
      const formula = `=${name}({${small.map((value) => value * scale).join(",")}}${extra})`;
      const expected = Array.from({ length: degree }).reduce<number>((scaled) => scaled * scale, reference);
      assert.ok(
        matchesScaled(formulaValue(formula), expected, scale, degree),
        `seed ${baseSeed}: ${formula} is ${String(formulaValue(formula))}, expected ${expected}`,
      );
    });
  });
});
