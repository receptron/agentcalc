// MEDIAN.WEIGHTED, PERCENTILE.WEIGHTED and STDEV.WEIGHTED, which Excel and Google Sheets do not
// have. Checked against statsmodels' DescrStatsW (the fixture written by
// tests/tools/generate_weighted_statistics_reference.py), the argument rules both ways, and
// generated inputs against properties that need no reference: equal weights and whole-number
// counts reduce to MEDIAN, STDEV.P and STDEV.S, a weight's unit changes nothing, and the percentile
// rises with k. Generated cases print their seed; rerun one with WEIGHTED_STATS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valuesOf } from "./formulaColumns.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import { cumulativeWeights, weightedMedian, weightedPercentile, weightedStdev } from "../../src/engine/functions/weighted-statistics-math.ts";
import { DIV_ZERO_ERROR, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { Weighted } from "../../src/engine/functions/sheets-statistics-math.ts";

const RELATIVE_TOLERANCE = 1e-12;
const GENERATED_CASES = 150;
const MAX_LENGTH = 15;
const MAX_COUNT = 4;
// Powers of two, so scaling a weight is exact and the boundary sums stay what they were.
const WEIGHT_SCALES = [2 ** -40, 2 ** -3, 2 ** 30];
const PERCENTILE_STEPS = 10;

const isClose = (actual: unknown, expected: number, floor = Number.MIN_VALUE): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= RELATIVE_TOLERANCE * Math.abs(expected) + floor;

// A standard deviation's rounding scales with the values, not with itself: statsmodels answers a
// few ulps of the values where they never vary, and the engine 0.
const roundingOf = (values: readonly number[]): number => RELATIVE_TOLERANCE * Math.max(...values.map(Math.abs));

interface ReferenceCase {
  formula: string;
  columns: number[][];
  value: string;
}

const isReferenceCase = (value: unknown): value is ReferenceCase =>
  typeof value === "object" &&
  value !== null &&
  typeof Reflect.get(value, "formula") === "string" &&
  typeof Reflect.get(value, "value") === "string" &&
  Array.isArray(Reflect.get(value, "columns"));

describe("against statsmodels' DescrStatsW", () => {
  it("answers every case of the fixture", () => {
    referenceCases("weighted-statistics-reference.json", isReferenceCase).forEach(({ formula, columns, value }) => {
      const [answer] = valuesOf([formula], columns);
      assert.ok(isClose(answer, Number(value), roundingOf(columns[0] ?? [])), `${formula} ${JSON.stringify(columns)}: ${String(answer)} vs ${value}`);
    });
  });
});

describe("the weighted percentile", () => {
  it("averages the two values either side when pW lands on a cumulative weight", () => {
    assert.equal(weightedMedian([1, 2, 3, 4].map((value) => ({ value, weight: 1 }))), 2.5);
    assert.equal(
      weightedPercentile(
        [
          { value: 1, weight: 1 },
          { value: 2, weight: 3 },
        ],
        0.25,
      ),
      1.5,
    );
    assert.equal(
      weightedPercentile(
        [
          { value: 1, weight: 1 },
          { value: 2, weight: 3 },
        ],
        0.2,
      ),
      1,
    );
    assert.equal(
      weightedPercentile(
        [
          { value: 1, weight: 1 },
          { value: 2, weight: 3 },
        ],
        0.3,
      ),
      2,
    );
  });

  it("takes the first and last value at 0 and 1", () => {
    const pairs = [
      { value: 5, weight: 2 },
      { value: -1, weight: 1 },
      { value: 9, weight: 1 },
    ];
    assert.equal(weightedPercentile(pairs, 0), -1);
    assert.equal(weightedPercentile(pairs, 1), 9);
  });
});

describe("the weighted percentile", () => {
  it("leaves a value of weight 0 out, and merges ties", () => {
    assert.equal(
      weightedMedian([
        { value: 1, weight: 1 },
        { value: 2, weight: 0 },
        { value: 3, weight: 1 },
      ]),
      2,
    );
    assert.deepEqual(
      cumulativeWeights([
        { value: 2, weight: 1 },
        { value: 1, weight: 0 },
        { value: 2, weight: 2 },
        { value: 0, weight: 1 },
      ]),
      [
        { value: 0, cumulative: 1 },
        { value: 2, cumulative: 4 },
      ],
    );
  });

  it("averages two values whose sum would pass the largest number", () => {
    assert.equal(formulaValue("=PERCENTILE.WEIGHTED({1e308,1.5e308},{1,1},0.5)"), 1.25e308);
    assert.equal(formulaValue("=PERCENTILE.WEIGHTED({-1e308,-1.5e308},{1,1},0.5)"), -1.25e308);
  });
});

describe("the weighted percentile", () => {
  it("answers the first and last values at k = 0 and 1, however the weights round", () => {
    assert.equal(
      weightedPercentile(
        [
          { value: 1, weight: 1e308 },
          { value: 2, weight: 1 },
        ],
        1,
      ),
      2,
    );
    assert.equal(
      weightedPercentile(
        [
          { value: 1, weight: 1 },
          { value: 2, weight: 1e308 },
        ],
        0,
      ),
      1,
    );
    assert.equal(formulaValue("=PERCENTILE.WEIGHTED({1,2},{1e308,1},1)"), 2);
  });

  it("never lands at k = 0, however small the first weight", () => {
    assert.equal(
      weightedPercentile(
        [
          { value: 1, weight: 1e-12 },
          { value: 2, weight: 1 },
        ],
        0,
      ),
      1,
    );
    assert.equal(
      weightedPercentile(
        [
          { value: 1, weight: 1e-300 },
          { value: 2, weight: 1 },
        ],
        0,
      ),
      1,
    );
  });
});

describe("the weighted percentile", () => {
  it("lands for a k typed to 15 digits", () => {
    const thirds = [1, 2, 3].map((value) => ({ value, weight: 1 }));
    assert.equal(weightedPercentile(thirds, 0.333333333333333), 1.5);
    assert.equal(formulaValue("=PERCENTILE.WEIGHTED({1,2,3},{1,1,1},0.666666666666667)"), 2.5);
  });

  it("decides a landing relative to the total, so tiny weights answer as unit ones", () => {
    const pairs = [1, 2, 3].map((value) => ({ value, weight: 1e-12 }));
    assert.equal(weightedMedian(pairs), 2);
    assert.equal(weightedPercentile(pairs, 0.34), 2);
  });

  it("refuses a k outside 0..1, a negative weight and weights adding to 0", () => {
    const pairs = [{ value: 1, weight: 1 }];
    [-0.01, 1.01, Number.NaN].forEach((k) => assert.equal(weightedPercentile(pairs, k), NUM_ERROR));
    assert.equal(
      weightedMedian([
        { value: 1, weight: -1 },
        { value: 2, weight: 2 },
      ]),
      NUM_ERROR,
    );
    assert.equal(weightedMedian([{ value: 1, weight: 0 }]), DIV_ZERO_ERROR);
    assert.equal(weightedMedian([]), DIV_ZERO_ERROR);
  });
});

describe("the weighted standard deviation", () => {
  it("divides by the total weight less ddof", () => {
    const pairs = [
      { value: 2, weight: 3 },
      { value: 4, weight: 1 },
    ];
    assert.ok(isClose(weightedStdev(pairs, 0), Math.sqrt(0.75)));
    assert.ok(isClose(weightedStdev(pairs, 1), 1));
  });

  it("answers exactly 0 for values that never vary, a weight-0 value aside", () => {
    assert.equal(
      weightedStdev(
        [
          { value: -35.1, weight: 0 },
          { value: 103.6, weight: 3 },
          { value: 103.6, weight: 0.7 },
        ],
        0,
      ),
      0,
    );
  });

  it("leaves a weight-0 value out, however large", () => {
    assert.equal(formulaValue("=STDEV.WEIGHTED({1e308,0},{1,0})"), 0);
  });

  it("does not overflow on values whose squares would", () => {
    assert.ok(isClose(formulaValue("=STDEV.WEIGHTED({-1e308,1e308},{1,1e308})"), 2e154));
    assert.ok(isClose(formulaValue("=STDEV.WEIGHTED({1,0},{1e-300,1e300})"), 1e-300));
    assert.ok(isClose(formulaValue("=STDEV.WEIGHTED({1e200,-1e200},{1,1})"), 1e200));
    assert.ok(isClose(formulaValue("=STDEV.WEIGHTED({1.5e308,-1.5e308},{1,1})"), 1.5e308));
    assert.ok(isClose(formulaValue("=STDEV.WEIGHTED({1e-200,3e-200},{1,1})"), 1e-200));
  });

  it("refuses a negative ddof, and a divisor at or below 0", () => {
    const pairs = [{ value: 2, weight: 1 }];
    assert.equal(weightedStdev(pairs, -1), NUM_ERROR);
    assert.equal(weightedStdev(pairs, 1), DIV_ZERO_ERROR);
    assert.equal(weightedStdev(pairs, 2), DIV_ZERO_ERROR);
    assert.equal(weightedStdev(pairs, 0), 0);
    assert.equal(weightedStdev([{ value: 2, weight: -1 }], 0), NUM_ERROR);
    assert.equal(weightedStdev([], 0), DIV_ZERO_ERROR);
  });

  it("answers #NUM! when the weights add past the largest number", () => {
    assert.equal(
      weightedStdev(
        [1, 2].map((value) => ({ value, weight: Number.MAX_VALUE })),
        0,
      ),
      NUM_ERROR,
    );
    assert.equal(weightedMedian([1, 2].map((value) => ({ value, weight: Number.MAX_VALUE }))), NUM_ERROR);
  });
});

describe("reading the arguments", () => {
  const columns = [
    [1, "x", 3, "", 5],
    [2, 1, "", 1, 2],
  ];

  it("leaves out a pair with a cell that is not a number, as AVERAGE.WEIGHTED", () => {
    assert.deepEqual(valuesOf(["=MEDIAN.WEIGHTED(A1:A5,B1:B5)", "=STDEV.WEIGHTED(A1:A5,B1:B5)", "=PERCENTILE.WEIGHTED(A1:A5,B1:B5,1)"], columns), [3, 2, 5]);
  });

  it("answers #VALUE! for ranges of different shapes, and the first error cell", () => {
    assert.equal(formulaValue("=MEDIAN.WEIGHTED({1,2},{1,2,3})"), "#VALUE!");
    assert.equal(formulaValue("=STDEV.WEIGHTED({1,2},{1,#N/A})"), "#N/A");
    assert.equal(formulaValue('=PERCENTILE.WEIGHTED({1,2},{1,1},"x")'), "#VALUE!");
    assert.equal(formulaValue('=STDEV.WEIGHTED({1,2},{1,1},"x")'), "#VALUE!");
  });

  it("reads a value written directly as a number, and ddof left out as 0", () => {
    assert.equal(formulaValue('=MEDIAN.WEIGHTED("5", 1)'), 5);
    assert.equal(formulaValue("=STDEV.WEIGHTED({2,4},{3,1},)"), formulaValue("=STDEV.WEIGHTED({2,4},{3,1})"));
    assert.ok(isClose(formulaValue("=STDEV.WEIGHTED({2,4},{3,1})"), Math.sqrt(0.75)));
  });

  it("takes exactly its arguments", () => {
    assert.equal(formulaValue("=MEDIAN.WEIGHTED({1,2})"), "#ERROR!");
    assert.equal(formulaValue("=PERCENTILE.WEIGHTED({1,2},{1,1})"), "#ERROR!");
    assert.equal(formulaValue("=STDEV.WEIGHTED({1,2},{1,1},0,1)"), "#ERROR!");
  });
});

interface Sample {
  values: number[];
  counts: number[];
}

const sample = (random: Random): Sample => {
  const length = 1 + Math.floor(random() * MAX_LENGTH);
  // A cell holds no -0 (a typed "-0" is 0) and the formula text writes it 0, so the pure functions get +0 too.
  const values = Array.from({ length }, () => Math.round((random() * 200 - 50) * 10) / 10 + 0);
  const counts = Array.from({ length }, () => Math.floor(random() * (MAX_COUNT + 1)));
  return { values, counts: counts.some((count) => count > 0) ? counts : [1, ...counts.slice(1)] };
};

const repeated = ({ values, counts }: Sample): number[] => values.flatMap((value, index) => Array.from({ length: counts[index] ?? 0 }, () => value));
const arrayOf = (numbers: readonly number[]): string => `{${numbers.join(",")}}`;
const call = (name: string, numbers: readonly number[]): unknown => formulaValue(`=${name}(${arrayOf(numbers)})`);

const pairsOf = ({ values, counts }: Sample): Weighted[] => values.map((value, index) => ({ value, weight: counts[index] ?? 0 }));

/** Counts as weights answer what MEDIAN, STDEV.P and STDEV.S answer over the values repeated; equal weights MEDIAN's. */
function checkReductions(drawn: Sample, where: string): void {
  const pairs = pairsOf(drawn);
  const expanded = repeated(drawn);
  assert.equal(formulaValue(`=MEDIAN.WEIGHTED(${arrayOf(drawn.values)},${arrayOf(drawn.counts)})`), call("MEDIAN", expanded), where);
  assert.ok(isClose(weightedStdev(pairs, 0), Number(call("STDEV.P", expanded))), where);
  if (expanded.length > 1) assert.ok(isClose(weightedStdev(pairs, 1), Number(call("STDEV.S", expanded))), where);
  assert.equal(weightedMedian(drawn.values.map((value) => ({ value, weight: 1 }))), call("MEDIAN", drawn.values), where);
}

/** The weights' unit changes nothing, and the percentile rises with k. */
function checkScaleAndOrder(drawn: Sample, where: string): void {
  const pairs = pairsOf(drawn);
  WEIGHT_SCALES.forEach((scale) => {
    const scaled = pairs.map((pair) => ({ value: pair.value, weight: pair.weight * scale }));
    assert.equal(weightedMedian(scaled), weightedMedian(pairs), `${where} scale ${scale}`);
    assert.ok(isClose(weightedStdev(scaled, 0), Number(weightedStdev(pairs, 0))), `${where} scale ${scale}`);
  });
  const percentiles = Array.from({ length: PERCENTILE_STEPS + 1 }, (_, step) => Number(weightedPercentile(pairs, step / PERCENTILE_STEPS)));
  assert.ok(
    percentiles.every((percentile, index) => index === 0 || percentile >= (percentiles[index - 1] ?? Number.NEGATIVE_INFINITY)),
    where,
  );
}

function checkSample(seed: number): void {
  const drawn = sample(seededRandom(seed));
  const where = `seed ${seed}: ${JSON.stringify(drawn)}`;
  checkReductions(drawn, where);
  checkScaleAndOrder(drawn, where);
}

describe("generated samples", () => {
  const baseSeed = Number(process.env["WEIGHTED_STATS_SEED"] ?? Date.now() % 1_000_000);

  it(`reduce to MEDIAN, STDEV.P and STDEV.S, ignore the weights' unit and rise with k (seed ${baseSeed})`, () => {
    console.log(`weighted statistics seed ${baseSeed}`);
    Array.from({ length: GENERATED_CASES }, (_, index) => baseSeed + index).forEach(checkSample);
  });
});
