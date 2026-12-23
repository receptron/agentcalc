// CROSTON: a worked example, the arguments and their refusals, and the pure rules.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { crostonForecast, demandIntervals, goldenSectionAlpha, sesForecast } from "../../src/engine/functions/croston-math.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";

const DEMANDS = [0, 3, 0, 0, 5, 0, 4];

const croston = (rest = "", values: readonly StoredCellValue[] = DEMANDS): CellValue[][] =>
  spilledBeside(
    `=CROSTON(A1:A${values.length}${rest})`,
    values.map((value) => [value]),
  );

describe("CROSTON on a worked example", () => {
  it("divides the smoothed size by the smoothed interval, one value per step", () => {
    const size = 0.9 * (0.9 * 3 + 0.1 * 3) + 0.1 * 5;
    const sizes = 0.1 * 4 + 0.9 * size;
    const interval = 0.1 * 2 + 0.9 * (0.1 * 3 + 0.9 * (0.1 * 2 + 0.9 * 2));
    assert.deepEqual(croston(), [[sizes / interval]]);
    assert.deepEqual(croston(',"classic",3'), [[sizes / interval], [sizes / interval], [sizes / interval]]);
  });

  it("smooths the sizes and the intervals each by its own alpha", () => {
    const sizes = 0.3 * 4 + 0.7 * (0.3 * 5 + 0.7 * 3);
    const intervals = 0.2 * 2 + 0.8 * (0.2 * 3 + 0.8 * 2);
    const classic = Number(croston(',"classic",1,{0.3,0.2}')[0]?.[0]);
    assert.ok(Math.abs(classic - sizes / intervals) <= 1e-12 * (sizes / intervals), String(classic));
  });

  it("scales SBA by 1 − α/2 of the intervals' smoothing", () => {
    const classic = Number(croston(',"classic",1,{0.3,0.2}')[0]?.[0]);
    assert.equal(croston(',"sba",1,{0.3,0.2}')[0]?.[0], classic * 0.9);
  });

  it("forecasts 0 for a series with no demand, by every method", () => {
    ["classic", "sba", "optimized", "tsb", "adida"].forEach((method) => assert.deepEqual(croston(`,"${method}"`, [0, 0, 0]), [[0]]));
  });

  it("reads a row as a column", () => {
    const row = spilledBeside(`=CROSTON(A1:G1)`, [DEMANDS]);
    assert.equal(row.length, 1);
    assert.equal(row[0]?.[0], croston()[0]?.[0]);
  });
});

describe("CROSTON's arguments", () => {
  it("refuses a negative demand, a missing point and an unknown method", () => {
    assert.deepEqual(croston("", [1, -1, 0]), [["#NUM!"]]);
    assert.deepEqual(croston("", [1, "", 0]), [["#VALUE!"]]);
    assert.deepEqual(croston(',"croston"'), [["#VALUE!"]]);
  });

  it("refuses a smoothing out of (0, 1], more than two of them, and one given to a searching method", () => {
    ["0", "1.5", "-0.1", "{0.1,0}"].forEach((alpha) => assert.deepEqual(croston(`,"classic",1,${alpha}`), [["#NUM!"]], alpha));
    assert.deepEqual(croston(',"tsb",1,{0.1,0.2,0.3}'), [["#VALUE!"]]);
    assert.deepEqual(croston(',"optimized",1,0.2'), [["#VALUE!"]]);
    assert.deepEqual(croston(',"adida",1,0.2'), [["#VALUE!"]]);
    assert.equal(croston(',"classic",1,1')[0]?.[0], 4 / 2);
  });

  it("refuses a horizon below 1", () => {
    assert.deepEqual(croston(',"classic",0'), [["#NUM!"]]);
  });

  it("takes up to 10,000 points and refuses more", () => {
    assert.equal(formulaValue("=CROSTON(SEQUENCE(10000,1,1,0))"), 1);
    assert.equal(formulaValue("=CROSTON(SEQUENCE(10001,1,1,0))"), "#NUM!");
  });
});

describe("CROSTON's pure rules", () => {
  it("measures intervals from position 1 to each demand", () => {
    assert.deepEqual(demandIntervals(DEMANDS), [2, 3, 2]);
    assert.deepEqual(demandIntervals([5, 5]), [1, 1]);
  });

  it("smooths from the first point, a single point its own forecast", () => {
    assert.equal(sesForecast([7], 0.5), 7);
    assert.equal(sesForecast([2, 4], 0.5), 0.5 * 4 + 0.5 * (0.5 * 2 + 0.5 * 2));
  });

  it("stops the search at once where every alpha scores the same, as golden_section_ses", () => {
    assert.equal(goldenSectionAlpha([1, 1, 1]), 0.2);
    const alpha = goldenSectionAlpha([1, 9, 2, 8, 3, 7, 4]);
    assert.ok(alpha >= 0.1 && alpha <= 0.3);
  });

  it("multiplies TSB's probability by its size", () => {
    const smoothing = { demand: 0.5, interval: 0.5 };
    assert.equal(crostonForecast([0, 2, 0, 4], "tsb", smoothing), sesForecast([0, 1, 0, 1], 0.5) * sesForecast([2, 4], 0.5));
  });
});
