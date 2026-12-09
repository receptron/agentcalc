// CONVERT's temperature pairs that need no Celsius round trip: a scale to itself, kelvin and Rankine,
// Fahrenheit and Rankine. Checked on the pure rule in both directions, on formulas against Excel's
// recorded answers, and over generated values. Rerun with DIRECT_TEMPERATURE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { directTemperature, type WrittenScale } from "../../src/engine/directTemperature.ts";
import { convertUnits } from "../../src/engine/unitConversion.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const plain = (scale: string): WrittenScale => ({ scale, prefix: 1 });
const SCALES = ["C", "F", "K", "Rank", "Reau"];
const THROUGH_CELSIUS: readonly [string, string][] = [
  ["C", "F"],
  ["F", "C"],
  ["C", "K"],
  ["K", "C"],
  ["C", "Rank"],
  ["Rank", "C"],
  ["C", "Reau"],
  ["F", "K"],
  ["K", "F"],
  ["F", "Reau"],
  ["K", "Reau"],
  ["Rank", "Reau"],
  ["Reau", "Rank"],
  ["Reau", "K"],
];

describe("directTemperature: the pairs it answers", () => {
  it("a scale to itself keeps the value, rescaled by the prefixes", () => {
    SCALES.forEach((scale) => assert.equal(directTemperature(0.001, plain(scale), plain(scale)), 0.001, scale));
    assert.equal(directTemperature(2, { scale: "K", prefix: 1000 }, plain("K")), 2000);
    assert.equal(directTemperature(2000, plain("K"), { scale: "K", prefix: 1000 }), 2);
  });

  it("kelvin and Rankine by the factor, Fahrenheit and Rankine by the offset", () => {
    assert.equal(directTemperature(1, plain("K"), plain("Rank")), 1.8);
    assert.equal(directTemperature(1, plain("Rank"), plain("K")), 1 / 1.8);
    assert.equal(directTemperature(0, plain("F"), plain("Rank")), 459.67);
    assert.equal(directTemperature(459.67, plain("Rank"), plain("F")), 0);
  });
});

describe("directTemperature: the pairs it leaves to Celsius, and unusual input", () => {
  it("is undefined for every pair that needs both a factor and an offset", () => {
    THROUGH_CELSIUS.forEach(([from, to]) => assert.equal(directTemperature(1, plain(from), plain(to)), undefined, `${from} to ${to}`));
  });

  it("is undefined for a scale it does not know, and passes NaN and infinities through", () => {
    assert.equal(directTemperature(1, plain("X"), plain("K")), undefined);
    assert.equal(directTemperature(1, plain("K"), plain("")), undefined);
    assert.ok(Number.isNaN(directTemperature(Number.NaN, plain("K"), plain("Rank"))));
    assert.equal(directTemperature(Infinity, plain("F"), plain("Rank")), Infinity);
    assert.equal(directTemperature(-Infinity, plain("Rank"), plain("Rank")), -Infinity);
  });
});

describe("CONVERT answers Excel recorded exactly", () => {
  it("kK to Rank (formulon Mac en-US, Mac ja-JP, Win ja-JP) and Rank to K (IronCalc)", () => {
    assert.equal(formulaValue('=CONVERT(1,"kK","Rank")'), 1.8);
    assert.equal(formulaValue('=CONVERT(1,"Rank","K")'), 0.5555555555555556);
    assert.equal(formulaValue('=CONVERT(12,"MK","K")'), 12000000);
  });

  it("a scale to itself is the number written", () => {
    assert.equal(formulaValue('=CONVERT(0.001,"K","K")'), 0.001);
    assert.equal(formulaValue('=CONVERT(2,"F","fah")'), 2);
    assert.equal(formulaValue('=CONVERT(0.5,"Rank","Rank")'), 0.5);
  });
});

const baseSeed = Number(process.env["DIRECT_TEMPERATURE_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 500;
const VALUE_SPREAD = 2000;
const ROUND_TRIP_ULPS = 2;

/** Whether `actual` is within `ulps` units in the last place of `expected`. */
const withinUlps = (actual: number, expected: number, ulps: number): boolean => Math.abs(actual - expected) <= ulps * Number.EPSILON * Math.abs(expected);

function converted(value: number, from: string, to: string): number {
  const answer = convertUnits(value, from, to);
  if (typeof answer !== "number") throw new Error(`${value} ${from} to ${to}: ${String(answer)}`);
  return answer;
}

describe(`generated values (seed ${baseSeed})`, () => {
  it("a scale to itself is exact, and kelvin to Rankine and back is within a rounding", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: TRIALS }).forEach(() => {
      const value = (random() - 1 / 2) * VALUE_SPREAD;
      const scale = pick(random, SCALES);
      const label = `seed ${baseSeed}: ${value}`;
      assert.equal(converted(value, scale, scale), value, `${label} ${scale}`);
      assert.ok(withinUlps(converted(converted(value, "K", "Rank"), "Rank", "K"), value, ROUND_TRIP_ULPS), `${label} K-Rank-K`);
      assert.equal(converted(value, "K", "Rank"), value * 1.8, `${label} K to Rank`);
      assert.equal(converted(value, "F", "Rank"), value + 459.67, `${label} F to Rank`);
    });
  });
});
