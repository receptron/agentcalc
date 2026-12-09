// COHEN.D, HEDGES.G and BOOTSTRAP.CI, which Excel and Google Sheets do not have. Checked against
// numpy over pingouin's formulas and against scipy's interval rules over the engine's own draws (the
// fixture written by tests/tools/generate_effect_size_reference.py), the argument rules both ways,
// and generated samples against properties that need no reference. Generated cases print their
// seed; rerun one with EFFECT_SIZE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valuesOf } from "./formulaColumns.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import { cohenD, hedgesCorrection, hedgesG } from "../../src/engine/functions/effect-sizes-math.ts";
import { bootstrapDistribution, bootstrapInterval, type Interval, type Statistic } from "../../src/engine/functions/bootstrap-math.ts";
import { uniformStream } from "../../src/engine/functions/random-math.ts";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";

const RELATIVE_TOLERANCE = 1e-9;
const GENERATED_CASES = 60;
const GENERATED_RESAMPLES = 200;

const isClose = (actual: unknown, expected: number, floor = 0): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= RELATIVE_TOLERANCE * Math.abs(expected) + floor;

/** A fixture value: a number written in full, or an error's text. */
const matches = (actual: CellValue | undefined, expected: string, floor: number): boolean =>
  expected.startsWith("#") ? actual === expected : isClose(actual, Number(expected), floor);

type Column = (number | string)[];

interface ReferenceCase {
  formula: string;
  columns: Column[];
  value?: string;
  values?: string[];
}

const isReferenceCase = (value: unknown): value is ReferenceCase =>
  typeof value === "object" &&
  value !== null &&
  typeof Reflect.get(value, "formula") === "string" &&
  Array.isArray(Reflect.get(value, "columns")) &&
  (typeof Reflect.get(value, "value") === "string" || Array.isArray(Reflect.get(value, "values")));

/** The case's answer: one cell, or the row BOOTSTRAP.CI spills beside the data. */
function answerOf({ formula, columns, value }: ReferenceCase): CellValue[] {
  if (value !== undefined) return valuesOf([formula], columns);
  const rows = Array.from({ length: Math.max(...columns.map((column) => column.length)) }, (_, row) => columns.map((column) => column[row] ?? ""));
  return spilledBeside(formula, rows)[0] ?? [];
}

// An interval's rounding scales with the data, not with its own width.
const floorOf = (columns: readonly Column[]): number =>
  RELATIVE_TOLERANCE * Math.max(0, ...columns.flat().map((cell) => (typeof cell === "number" ? Math.abs(cell) : 0)));

describe("against numpy and scipy", () => {
  it("answers every case of the fixture", () => {
    referenceCases("effect-size-reference.json", isReferenceCase).forEach((reference) => {
      const expected = reference.values ?? [reference.value ?? ""];
      const answer = answerOf(reference);
      const floor = floorOf(reference.columns);
      assert.ok(
        expected.every((text, index) => matches(answer[index], text, floor)),
        `${reference.formula} ${JSON.stringify(reference.columns)}: ${JSON.stringify(answer)} vs ${JSON.stringify(expected)}`,
      );
    });
  });
});

describe("COHEN.D and HEDGES.G", () => {
  it("divide by the pooled spread, or paired by the root of the variances' average", () => {
    assert.ok(isClose(cohenD([1, 2, 3], [2, 3, 4], false), -1));
    assert.ok(isClose(cohenD([1, 2, 3], [4, 6, 8], true), -4 / Math.sqrt(2.5)));
    assert.ok(isClose(hedgesG([1, 2, 3], [2, 3, 4], false), -(1 - 3 / 15)));
    assert.equal(hedgesCorrection(2, 2), 1 - 3 / 7);
  });

  it("answer #DIV/0! for a group of fewer than two numbers, or no spread", () => {
    assert.equal(cohenD([1], [2, 3], false), DIV_ZERO_ERROR);
    assert.equal(hedgesG([1, 2], [], false), DIV_ZERO_ERROR);
    assert.equal(cohenD([2, 2], [5, 5], false), DIV_ZERO_ERROR);
    assert.equal(cohenD([2, 2, 2], [5, 5, 5], true), DIV_ZERO_ERROR);
  });

  it("read the ranges as T.TEST: text and blanks skipped, the first error the answer, paired rows of one length", () => {
    const columns = [
      [1, "x", 2, 3, ""],
      [2, 3, "", 4, 9],
    ];
    assert.deepEqual(valuesOf(["=COHEN.D(A1:A5,B1:B5)", "=COHEN.D(A1:A5,B1:B5,TRUE)"], columns), [
      cohenD([1, 2, 3], [2, 3, 4, 9], false),
      cohenD([1, 3], [2, 4], true),
    ]);
    assert.equal(formulaValue("=COHEN.D({1,2,#N/A},{1,2})"), "#N/A");
    assert.equal(formulaValue("=COHEN.D({1,2,3},{1,2},TRUE)"), "#N/A");
    assert.equal(formulaValue('=COHEN.D({1,2,3},{1,2,4},"x")'), "#VALUE!");
    assert.equal(formulaValue("=HEDGES.G({1,2})"), "#ERROR!");
  });
});

const COLUMN = [[3], [1], [4], [1], [5], [9], [2], [6]];
const spilled = (formula: string): CellValue[] => spilledBeside(formula, COLUMN)[0] ?? [];

describe("BOOTSTRAP.CI", () => {
  it("answers one row, the same for one seed and another for another; left out, the seed is 0", () => {
    const answer = spilled("=BOOTSTRAP.CI(A1:A8,AVERAGE,0.9,500,3)");
    assert.equal(answer.length, 2);
    assert.deepEqual(spilled("=BOOTSTRAP.CI(A1:A8,AVERAGE,0.9,500,3)"), answer);
    assert.notDeepEqual(spilled("=BOOTSTRAP.CI(A1:A8,AVERAGE,0.9,500,4)"), answer);
    assert.deepEqual(spilled("=BOOTSTRAP.CI(A1:A8,AVERAGE,0.9,500)"), spilled("=BOOTSTRAP.CI(A1:A8,AVERAGE,0.9,500,0)"));
    assert.deepEqual(spilled("=BOOTSTRAP.CI(A1:A8,AVERAGE)"), spilled('=BOOTSTRAP.CI(A1:A8,AVERAGE,0.95,9999,0,"BCa")'));
  });

  it("takes a function name or a LAMBDA as the statistic", () => {
    assert.deepEqual(spilled("=BOOTSTRAP.CI(A1:A8,LAMBDA(x,AVERAGE(x)),0.9,300,1)"), spilled("=BOOTSTRAP.CI(A1:A8,AVERAGE,0.9,300,1)"));
  });

  it("answers #NUM! for a confidence, resample count or seed out of range", () => {
    ["0", "1", "1.5"].forEach((confidence) => assert.deepEqual(spilled(`=BOOTSTRAP.CI(A1:A8,AVERAGE,${confidence})`), ["#NUM!"]));
    ["0", "50001"].forEach((resamples) => assert.deepEqual(spilled(`=BOOTSTRAP.CI(A1:A8,AVERAGE,0.9,${resamples})`), ["#NUM!"]));
    ["-1", "4294967296"].forEach((seed) => assert.deepEqual(spilled(`=BOOTSTRAP.CI(A1:A8,AVERAGE,0.9,10,${seed})`), ["#NUM!"]));
  });

  it("answers #VALUE! for an unknown method, a statistic that is not a function or answers text", () => {
    assert.deepEqual(spilled('=BOOTSTRAP.CI(A1:A8,AVERAGE,0.9,10,0,"normal")'), ["#VALUE!"]);
    assert.deepEqual(spilled("=BOOTSTRAP.CI(A1:A8,5)"), ["#VALUE!"]);
    assert.deepEqual(spilled('=BOOTSTRAP.CI(A1:A8,LAMBDA(x,"a"),0.9,10)'), ["#VALUE!"]);
    assert.deepEqual(spilled("=BOOTSTRAP.CI(A1:A8,LAMBDA(x,{1,2}),0.9,10)"), ["#CALC!"]);
  });

  it("answers the statistic's error, the data's first error, #DIV/0! under two numbers, #NUM! for a degenerate BCa", () => {
    assert.deepEqual(spilled("=BOOTSTRAP.CI(A1:A8,LAMBDA(x,1/0),0.9,10)"), ["#DIV/0!"]);
    assert.deepEqual(spilledBeside("=BOOTSTRAP.CI(A1:A2,AVERAGE)", [[1], ["=NA()"]])[0], ["#N/A"]);
    assert.deepEqual(spilledBeside("=BOOTSTRAP.CI(A1:A2,AVERAGE)", [[1], ["x"]])[0], ["#DIV/0!"]);
    assert.deepEqual(spilledBeside("=BOOTSTRAP.CI(A1:A3,AVERAGE,0.9,50)", [[2], [2], [2]])[0], ["#NUM!"]);
  });
});

const draw = (random: Random, length: number): number[] => Array.from({ length }, () => Math.round((random() * 40 - 10) * 100) / 100);

/** d turns sign with the groups swapped, holds under a shared shift and scale, and g is d shrunk by the correction. */
function checkEffectSizes(random: Random, where: string): void {
  const [first, second] = [draw(random, 2 + Math.floor(random() * 10)), draw(random, 2 + Math.floor(random() * 10))];
  const d = cohenD(first, second, false);
  if (isSpreadsheetErrorValue(d)) return;
  const [scale, shift] = [random() * 4 - 2 || 1, random() * 100 - 50];
  const moved = (values: number[]): number[] => values.map((value) => value * scale + shift);
  assert.ok(isClose(cohenD(second, first, false), -d, 1e-12), where);
  assert.ok(isClose(cohenD(moved(first), moved(second), false), Math.sign(scale) * d, 1e-9), where);
  assert.ok(isClose(hedgesG(first, second, false), d * hedgesCorrection(first.length, second.length)), where);
  assert.ok(Math.abs(Number(hedgesG(first, second, false))) <= Math.abs(d), where);
}

const intervalOf = (interval: Interval | SpreadsheetError, where: string): Interval => {
  assert.ok(Array.isArray(interval), where);
  return interval;
};

const mean: Statistic = (sample) => sample.reduce((sum, value) => sum + value, 0) / sample.length;

/** A higher confidence widens the percentile interval; the basic one mirrors it about the estimate. */
function checkIntervals(random: Random, where: string): void {
  const data = draw(random, 3 + Math.floor(random() * 15));
  const distribution = bootstrapDistribution(data, GENERATED_RESAMPLES, uniformStream(Math.floor(random() * 1000)), mean);
  assert.ok(Array.isArray(distribution), where);
  const input = { data, estimate: Number(mean(data)), distribution, statistic: mean };
  const [[narrowLow, narrowHigh], [wideLow, wideHigh], [basicLow, basicHigh]] = [
    intervalOf(bootstrapInterval(input, 0.8, "percentile"), where),
    intervalOf(bootstrapInterval(input, 0.95, "percentile"), where),
    intervalOf(bootstrapInterval(input, 0.8, "basic"), where),
  ];
  assert.ok(wideLow <= narrowLow && narrowLow <= narrowHigh && narrowHigh <= wideHigh, where);
  assert.ok(isClose(basicLow, 2 * input.estimate - narrowHigh, 1e-9) && isClose(basicHigh, 2 * input.estimate - narrowLow, 1e-9), where);
}

describe("generated samples", () => {
  const baseSeed = Number(process.env["EFFECT_SIZE_SEED"] ?? Date.now() % 1_000_000);

  it(`hold the effect sizes' symmetries and the intervals' order (seed ${baseSeed})`, () => {
    console.log(`effect size seed ${baseSeed}`);
    Array.from({ length: GENERATED_CASES }, (_, index) => baseSeed + index).forEach((seed) => {
      const random = seededRandom(seed);
      checkEffectSizes(random, `seed ${seed}`);
      checkIntervals(random, `seed ${seed}`);
    });
  });
});
