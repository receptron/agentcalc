// QUANTILE and RANKS' pct: the issue's examples, the argument rules, the pure rule in quantile-math.ts,
// and properties that hold for any data. numpy's and pandas' own answers are in
// test_quantileReference.ts. Generated cases print their seed; rerun with QUANTILE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { percentileInclusive } from "../../src/engine/functions/analysis-math.ts";
import { percentileExclusive } from "../../src/engine/functions/descriptive-math.ts";
import { QUANTILE_METHODS, quantile } from "../../src/engine/functions/quantile-math.ts";
import { ranked, RANK_METHODS } from "../../src/engine/functions/series-order-math.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const ONE_TO_SIX = [1, 2, 3, 4, 5, 6];

/** What `formula` (with RANGE standing for the values' range) spills beside the values down column A, as one list. */
const along = (formula: string, values: readonly StoredCellValue[] = ONE_TO_SIX): CellValue[] =>
  spilledBeside(
    formula.replace("RANGE", `A1:A${values.length}`),
    values.map((value) => [value]),
  ).flat();

describe("QUANTILE, the issue's examples", () => {
  it("answers numpy's quantile of 1..6 at 0.3 by every method", () => {
    const expected: Record<string, number> = {
      linear: 2.5,
      lower: 2,
      higher: 3,
      midpoint: 2.5,
      nearest: 3,
      hazen: 2.3,
      weibull: 2.0999999999999996,
      median_unbiased: 2.2333333333333334,
      normal_unbiased: 2.25,
      inverted_cdf: 2,
      averaged_inverted_cdf: 2,
      closest_observation: 2,
      interpolated_inverted_cdf: 1.7999999999999998,
    };
    QUANTILE_METHODS.forEach((method) => assert.deepEqual(along(`=QUANTILE(RANGE, 0.3, "${method}")`), [expected[method]], method));
  });
  it("is PERCENTILE.INC by default, and answers each q of an array", () => {
    assert.deepEqual(along("=QUANTILE(RANGE, 0.3)"), along("=PERCENTILE.INC(RANGE, 0.3)"));
    assert.deepEqual(along('=QUANTILE(RANGE, {0.3;0.5;1}, "lower")'), [2, 3, 6]);
    assert.deepEqual(spilledBeside('=QUANTILE({1,2,3,4,5,6}, {0.25,0.75}, "hazen")', [[""]]), [[2, 5]]);
  });
});

describe("QUANTILE's arguments", () => {
  it("reads the method in any case, and refuses another word", () => {
    assert.deepEqual(along('=QUANTILE(RANGE, 0.3, "Median_Unbiased")'), [2.2333333333333334]);
    assert.deepEqual(along('=QUANTILE(RANGE, 0.3, "ordinal")'), ["#VALUE!"]);
    assert.deepEqual(along("=QUANTILE(RANGE, 0.3, 1)"), ["#VALUE!"]);
  });
  it("refuses q outside 0 to 1, and no numbers, with #NUM!", () => {
    assert.deepEqual(along("=QUANTILE(RANGE, -0.01)"), ["#NUM!"]);
    assert.deepEqual(along("=QUANTILE(RANGE, 1.01)"), ["#NUM!"]);
    assert.deepEqual(along("=QUANTILE(RANGE, 0.5)", ["", "a", true]), ["#NUM!"]);
  });
  it("reads data as PERCENTILE does: blanks, text and logicals in a range left out, an error the answer", () => {
    assert.deepEqual(along('=QUANTILE(RANGE, 0.5, "lower")', [4, "", "x", true, 1, 9]), [4]);
    assert.deepEqual(along("=QUANTILE(RANGE, 0.5)", [1, "#DIV/0!", 3]), along("=PERCENTILE.INC(RANGE, 0.5)", [1, "#DIV/0!", 3]));
    assert.deepEqual(along('=QUANTILE(RANGE, "x")'), ["#VALUE!"]);
  });
});

describe("quantile-math's rule", () => {
  it("rounds nearest half to even, as numpy's around", () => {
    assert.equal(quantile([10, 20, 30, 40, 50], 0.125, "nearest"), 10);
    assert.equal(quantile([10, 20, 30, 40, 50], 0.375, "nearest"), 30);
    assert.equal(quantile([10, 20], 0.5, "nearest"), 10);
  });
  it("takes the averaged and closest observations at the boundaries", () => {
    assert.equal(quantile([1, 2, 3, 4], 0.5, "averaged_inverted_cdf"), 2.5);
    assert.equal(quantile([1, 2, 3, 4], 0.5, "inverted_cdf"), 2);
    assert.equal(quantile([1, 2, 3, 4], 0.125, "closest_observation"), 1);
    assert.equal(quantile([1, 2, 3, 4], 0.375, "closest_observation"), 2);
    assert.equal(quantile([1, 2, 3, 4], 0.625, "closest_observation"), 2);
  });
  it("holds q past a method's range to the end values", () => {
    assert.equal(quantile([1, 2, 3], 0, "interpolated_inverted_cdf"), 1);
    assert.equal(quantile([1, 2, 3], 0.1, "weibull"), 1);
    assert.equal(quantile([1, 2, 3], 0.95, "weibull"), 3);
    assert.equal(quantile([7], 0.4, "hazen"), 7);
  });
  it("interpolates back from the upper value at a weight of one half or more, as numpy's _lerp", () => {
    assert.equal(quantile([0.28, 8.64], 0.72, "linear"), 6.2992);
    assert.equal(percentileInclusive([0.28, 8.64], 0.72), 6.299200000000001);
  });
  it("answers #NUM! for no values, q outside 0 to 1 or not a number, and an answer past the largest number", () => {
    assert.equal(quantile([], 0.5, "linear"), NUM_ERROR);
    assert.equal(quantile([1], Number.NaN, "linear"), NUM_ERROR);
    assert.equal(quantile([1], 1.5, "lower"), NUM_ERROR);
    assert.equal(quantile([-Number.MAX_VALUE, Number.MAX_VALUE], 0.5, "linear"), NUM_ERROR);
  });
});

describe("RANKS' pct, the issue's examples", () => {
  it("divides by the points ranked, and dense by the distinct values", () => {
    const values = [3, 1, 2, 2, ""];
    const expected: Record<string, CellValue[]> = {
      average: [1, 0.25, 0.625, 0.625, "#N/A"],
      min: [1, 0.25, 0.5, 0.5, "#N/A"],
      max: [1, 0.25, 0.75, 0.75, "#N/A"],
      first: [1, 0.25, 0.5, 0.75, "#N/A"],
      dense: [1, 1 / 3, 2 / 3, 2 / 3, "#N/A"],
    };
    RANK_METHODS.forEach((method) => assert.deepEqual(along(`=RANKS(RANGE, "${method}", TRUE, , TRUE)`, values), expected[method], method));
  });
  it("counts within each group, and is the plain rank when FALSE or left out", () => {
    assert.deepEqual(spilledBeside('=RANKS({3;1;2;2}, "min", TRUE, {1;1;2;2}, TRUE)', [[""]]), [[1], [0.5], [0.5], [0.5]]);
    assert.deepEqual(along("=RANKS(RANGE, , , , FALSE)", [3, 1, 2]), along("=RANKS(RANGE)", [3, 1, 2]));
    assert.deepEqual(along('=RANKS(RANGE, , , , "x")', [3, 1, 2]), ["#VALUE!"]);
  });
});

const baseSeed = Number(process.env["QUANTILE_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 300;
const MAX_LENGTH = 15;
const SPREAD = 100;
const TIGHT = 1e-12;
const DISCRETE = ["lower", "higher", "nearest", "inverted_cdf", "closest_observation"] as const;
// The methods whose last point always takes the last rank; "min" and "average" share it with its ties.
const TOPPED_AT_ONE = new Set(["max", "first", "dense"]);

/** Values with ties: some drawn from a small pool, the rest two-decimal numbers. */
function drawnValues(random: Random): number[] {
  const pool = [Math.round((random() - 0.5) * SPREAD), Math.round((random() - 0.5) * SPREAD)];
  return Array.from({ length: 1 + Math.floor(random() * MAX_LENGTH) }, () =>
    random() < 0.3 ? pick(random, pool) : Math.round((random() - 0.5) * SPREAD * 100) / 100,
  );
}

/** Whether two answers agree to a tolerance scaled to the values' size. */
const agreeWithin = (values: readonly number[], left: unknown, right: unknown): boolean =>
  typeof left === "number" && typeof right === "number" ? Math.abs(left - right) <= TIGHT * Math.max(1, ...values.map(Math.abs)) : left === right;

describe(`for any data (seed ${baseSeed})`, () => {
  it("linear is PERCENTILE.INC, and weibull PERCENTILE.EXC where that is defined", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const values = drawnValues(random);
      const q = random();
      const label = `seed ${baseSeed}: ${values.join(",")} q ${q}`;
      assert.ok(agreeWithin(values, quantile(values, q, "linear"), percentileInclusive(values, q)), label);
      const exclusive = percentileExclusive(values, q);
      if (typeof exclusive === "number") assert.ok(agreeWithin(values, quantile(values, q, "weibull"), exclusive), label);
    });
  });
  it("every method answers within the values, rises with q, and the discrete ones answer a value", () => {
    forTrials(baseSeed + 1, TRIALS, (random) => {
      const values = drawnValues(random);
      const [low, high] = [random(), random()].toSorted((a, b) => a - b);
      QUANTILE_METHODS.forEach((method) => {
        const [atLow, atHigh] = [quantile(values, low ?? 0, method), quantile(values, high ?? 1, method)];
        const label = `seed ${baseSeed + 1}: ${values.join(",")} ${method} at ${low}, ${high}`;
        assert.ok(typeof atLow === "number" && typeof atHigh === "number", label);
        assert.ok(atLow >= Math.min(...values) && atHigh <= Math.max(...values) && atLow <= atHigh, label);
      });
      DISCRETE.forEach((method) => assert.ok(values.includes(Number(quantile(values, low ?? 0, method))), `seed ${baseSeed + 1}: ${method}`));
    });
  });
  it("lower ≤ midpoint ≤ higher, the midpoint halfway", () => {
    forTrials(baseSeed + 2, TRIALS, (random) => {
      const values = drawnValues(random);
      const q = random();
      const [lower, midpoint, higher] = (["lower", "midpoint", "higher"] as const).map((method) => Number(quantile(values, q, method)));
      assert.ok(agreeWithin(values, midpoint, ((lower ?? 0) + (higher ?? 0)) / 2), `seed ${baseSeed + 2}: ${values.join(",")} q ${q}`);
    });
  });
  it("RANKS' pct times the points ranked (distinct values for dense) is the plain rank, and the top one is 1 by max, first and dense", () => {
    forTrials(baseSeed + 3, TRIALS, (random) => {
      const cells: CellValue[] = drawnValues(random).map((value) => (random() < 0.2 ? "" : value));
      const present = cells.filter((cell): cell is number => typeof cell === "number");
      const method = pick(random, RANK_METHODS);
      const ascending = random() < 0.5;
      const divisor = method === "dense" ? new Set(present).size : present.length;
      const [plain, fractions] = [ranked(cells, method, ascending), ranked(cells, method, ascending, true)];
      const label = `seed ${baseSeed + 3}: ${JSON.stringify(cells)} ${method} ${ascending}`;
      assert.ok(Array.isArray(plain) && Array.isArray(fractions), label);
      fractions.forEach((fraction, index) =>
        assert.ok(typeof fraction === "number" ? agreeWithin([], fraction * divisor, plain[index]) : fraction === plain[index], label),
      );
      if (present.length > 0 && TOPPED_AT_ONE.has(method)) assert.ok(fractions.includes(1), label);
    });
  });
});
