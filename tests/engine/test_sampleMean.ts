// sampleMean: a sample whose values are all the same is that value exactly; any other sample is
// summed and divided as before. Generated cases print their seed; rerun one with SAMPLE_MEAN_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { sampleMean } from "../../src/engine/functions/sampleMean.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const summedMean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
const VALUES = [28.67, 0.1, -3.3, 1 / 3, 123456.789, 1e-200, 1e300, 7, 0, -0, -1e-310];

describe("sampleMean", () => {
  it("is the value of a sample without spread, where summing leaves rounding", () => {
    assert.notEqual(summedMean([28.67, 28.67, 28.67, 28.67, 28.67]), 28.67);
    assert.equal(sampleMean([28.67, 28.67, 28.67, 28.67, 28.67]), 28.67);
    assert.equal(sampleMean([0.1, 0.1, 0.1]), 0.1);
  });

  it("answers as summing does for an empty sample, zeros of either sign, and NaN", () => {
    assert.ok(Number.isNaN(sampleMean([])));
    assert.ok(Object.is(sampleMean([-0, -0]), 0));
    assert.ok(Object.is(sampleMean([0, -0]), summedMean([0, -0])));
    assert.ok(Number.isNaN(sampleMean([Number.NaN, Number.NaN])));
  });

  it("reaches the cell functions: VAR.S, AVERAGE and AVERAGEIF of five 28.67s", () => {
    assert.equal(formulaValue("=VAR.S(28.67,28.67,28.67,28.67,28.67)"), 0);
    assert.equal(formulaValue("=AVERAGE(28.67,28.67,28.67,28.67,28.67)-28.67"), 0);
    assert.equal(valueBelow([[28.67], [28.67], [28.67], [28.67], [28.67]], '=AVERAGEIF(A1:A5,">0")'), 28.67);
  });
});

const baseSeed = Number(process.env["SAMPLE_MEAN_SEED"] ?? Date.now() % 1_000_000);

describe(`over generated samples (seed ${baseSeed})`, () => {
  it("a flat sample is its value (0 for -0); any other answers exactly as summing does", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 500 }).forEach(() => {
      const value = VALUES[Math.floor(random() * VALUES.length)] ?? 0;
      const count = 1 + Math.floor(random() * 12);
      const flat = Array.from({ length: count }, () => value);
      const varied = flat.map((entry, index) => (index === count - 1 && count > 1 ? entry * 2 + 1 : entry));
      assert.ok(Object.is(sampleMean(flat), value === 0 ? 0 : value), `seed ${baseSeed}: ${JSON.stringify(flat)}`);
      assert.ok(Object.is(sampleMean(varied), count > 1 ? summedMean(varied) : value === 0 ? 0 : value), `seed ${baseSeed}: ${JSON.stringify(varied)}`);
    });
  });
});
