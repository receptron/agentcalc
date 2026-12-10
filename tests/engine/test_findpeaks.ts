// FINDPEAKS: the issue's examples from scipy 1.18.1, the arguments, and generated properties (seed
// printed; FINDPEAKS_SEED reruns one).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findPeaks, localMaxima, prominence } from "../../src/engine/functions/findpeaks-math.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

/** What `formula` spills over the values down column A. */
const down = (formula: string, values: readonly StoredCellValue[]): CellValue[][] =>
  spilledBeside(
    formula.replace("DATA", `A1:A${values.length}`),
    values.map((value) => [value]),
  );

const ISSUE = [0, 2, 1, 3, 7, 4, 2, 6, 5, 1, 8, 0];
const positions = (rows: CellValue[][]): CellValue[] => rows.map((row) => row[0] ?? "");

describe("the issue's examples (scipy 1.18.1)", () => {
  it("finds the local maxima, each with its value and prominence", () => {
    assert.deepEqual(down("=FINDPEAKS(DATA)", ISSUE), [
      [2, 2, 1],
      [5, 7, 6],
      [8, 6, 4],
      [11, 8, 8],
    ]);
  });

  it("filters by prominence, distance and height", () => {
    assert.deepEqual(down("=FINDPEAKS(DATA, , , 3)", ISSUE), [
      [5, 7, 6],
      [8, 6, 4],
      [11, 8, 8],
    ]);
    assert.deepEqual(positions(down("=FINDPEAKS(DATA, , 4)", ISSUE)), [5, 11]);
    assert.deepEqual(positions(down("=FINDPEAKS(DATA, 5)", ISSUE)), [5, 8, 11]);
    // Both filters keep a peak exactly at the bound, as scipy's >=.
    assert.deepEqual(positions(down("=FINDPEAKS(DATA, 6)", ISSUE)), [5, 8, 11]);
    assert.deepEqual(positions(down("=FINDPEAKS(DATA, , , 4)", ISSUE)), [5, 8, 11]);
  });

  it("reports a flat top's middle, rounded down, and never the ends", () => {
    assert.deepEqual(positions(down("=FINDPEAKS(DATA)", [0, 1, 2, 2, 3, 1, 0, 2, 2, 0, 1, 1, 1, 1, 0])), [5, 8, 12]);
    assert.deepEqual(down("=FINDPEAKS(DATA)", [5, 1, 5]), [["#CALC!"]]);
  });

  it("keeps the later of equal peaks first under distance, as scipy", () => {
    const tied = [0, 5, 0, 5, 0, 5, 0, 5, 0, 3, 0, 5, 0];
    assert.deepEqual(positions(down("=FINDPEAKS(DATA, , 3)", tied)), [4, 8, 12]);
    assert.deepEqual(positions(down("=FINDPEAKS(DATA, , 5)", tied)), [6, 12]);
  });
});

describe("the arguments", () => {
  it("reads a row as a column", () => {
    assert.deepEqual(spilledBeside("=FINDPEAKS(A1:L1)", [ISSUE]), down("=FINDPEAKS(DATA)", ISSUE));
  });

  it("answers #CALC! for no peak: fewer than three points, flat data, or every peak filtered out", () => {
    assert.deepEqual(down("=FINDPEAKS(DATA)", [1, 2]), [["#CALC!"]]);
    assert.deepEqual(down("=FINDPEAKS(DATA)", [3, 3, 3, 3]), [["#CALC!"]]);
    assert.deepEqual(down("=FINDPEAKS(DATA, 100)", ISSUE), [["#CALC!"]]);
  });

  it("refuses a distance below 1, a blank or text, and passes an error on", () => {
    assert.deepEqual(down("=FINDPEAKS(DATA, , 0.5)", ISSUE), [["#NUM!"]]);
    assert.deepEqual(down("=FINDPEAKS(DATA, , 1)", ISSUE), down("=FINDPEAKS(DATA)", ISSUE));
    assert.deepEqual(down("=FINDPEAKS(DATA)", [0, 2, "", 1]), [["#VALUE!"]]);
    assert.deepEqual(down('=FINDPEAKS(DATA, "a")', ISSUE), [["#VALUE!"]]);
    assert.deepEqual(down("=FINDPEAKS(DATA)", [0, "=NA()", 1]), [["#N/A"]]);
  });

  it("walks a long series in linear time without deep recursion", () => {
    const long = Array.from({ length: 200_000 }, (_, at) => Math.sin(at / 7) + (at % 3) * 0.01);
    assert.ok(findPeaks(long, { distance: 3, prominence: 0.5 }).length > 0);
  });
});

const TRIALS = 200;
const baseSeed = Number(process.env["FINDPEAKS_SEED"] ?? Date.now() % 1_000_000);
console.log(`FINDPEAKS_SEED=${baseSeed}`);

const drawnSeries = (random: Random): number[] => {
  const levels = pick(random, [2, 3, 5, 1000]);
  return Array.from({ length: Math.floor(random() * 60) }, () => Math.floor(random() * levels));
};

/** Every flat top [l, r] with a lower point on each side, by its middle: the definition, checked point by point. */
const plateauMiddles = (x: readonly number[]): number[] =>
  x.flatMap((value, left) => {
    if (left < 1 || !((x[left - 1] ?? value) < value)) return [];
    const right = x.findIndex((other, at) => at > left && other !== value) - 1;
    return right >= left && right <= x.length - 2 && (x[right + 1] ?? value) < value ? [Math.floor((left + right) / 2)] : [];
  });

describe("generated series", () => {
  it("finds every flat top that falls on both sides, and nothing else", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const x = drawnSeries(random);
      assert.deepEqual(localMaxima(x), plateauMiddles(x), `seed ${baseSeed}: ${x.join(",")}`);
    });
  });

  it("keeps peaks at least ceil(distance) apart, each dropped one beside a kept one no lower", () => {
    forTrials(baseSeed + 1, TRIALS, (random) => {
      const [x, distance] = [drawnSeries(random), 1 + random() * 6];
      const kept = findPeaks(x, { distance }).map(({ index }) => index);
      const reach = Math.ceil(distance);
      kept.slice(1).forEach((peak, at) => assert.ok(peak - (kept[at] ?? 0) >= reach, `seed ${baseSeed}`));
      localMaxima(x)
        .filter((peak) => !kept.includes(peak))
        .forEach((peak) =>
          assert.ok(
            kept.some((other) => Math.abs(other - peak) < reach && (x[other] ?? 0) >= (x[peak] ?? 0)),
            `seed ${baseSeed}: ${peak}`,
          ),
        );
    });
  });

  it("filters by height and prominence as a subset with the same prominences", () => {
    forTrials(baseSeed + 2, TRIALS, (random) => {
      const [x, height, least] = [drawnSeries(random), random() * 4, random() * 3];
      const all = findPeaks(x, {});
      all.forEach(({ index, prominence: each }) => assert.ok(each > 0 && each === prominence(x, index)));
      const expected = all.filter(({ index, prominence: each }) => (x[index] ?? 0) >= height && each >= least);
      assert.deepEqual(findPeaks(x, { height, prominence: least }), expected, `seed ${baseSeed}`);
    });
  });
});
