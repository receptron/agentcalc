// SAMPLE: numpy's stream, pandas' sizes, the arguments both ways, and properties over generated seeds.
// Rerun a generated case with SAMPLE_SEED=<seed>.
//
// The raw words are numpy 2.5.2's:
//   python3 -c "import numpy as np; [print([int(r.randint(0, 2**32, dtype=np.uint64)) for _ in range(2)])
//     for r in (np.random.RandomState(s) for s in (5489, 1, 4294967295))]"
//   python3 -c "import numpy as np; r=np.random.RandomState(5489); w=[int(r.randint(0, 2**32, dtype=np.uint64)) for _ in range(2000)];
//     print([w[i] for i in (399, 623, 624, 1999)])"
// and #1411's example rows are pandas 3.0.5's:
//   python3 -c "import pandas as pd; d=pd.DataFrame({'i':range(10)});
//     print(d.sample(4, random_state=1)['i'].tolist(), d.sample(5, replace=True, random_state=1)['i'].tolist(),
//           d.sample(frac=0.25, random_state=1)['i'].tolist())"
// tests/engine/test_sampleReference.ts compares generated cases with pandas itself.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { MAX_TABLE_CELLS } from "../../src/engine/cellArray.ts";
import { boundedIndex, mersenneTwister } from "../../src/engine/functions/mt19937.ts";
import { MAX_SEED, roundHalfEven, sampledRows, sampleFits, sampleSeed, sampleSize } from "../../src/engine/functions/sample-math.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const TEN_ROWS: StoredCellValue[][] = [["i", "v"], ...Array.from({ length: 10 }, (_row, at): StoredCellValue[] => [at, at * 10])];
/** The first two words of a seed's stream. */
function firstWords(seed: number): number[] {
  const next = mersenneTwister(seed);
  return [next(), next()];
}

const rowsOf = (indexes: number[]): CellValue[][] => indexes.map((at) => [at, at * 10]);

describe("mersenneTwister and boundedIndex", () => {
  it("draws numpy's words", () => {
    assert.deepEqual(firstWords(5489), [3499211612, 581869302]);
    assert.deepEqual(firstWords(1), [1791095845, 4282876139]);
    assert.deepEqual(firstWords(MAX_SEED), [419326371, 479346978]);
  });
  it("keeps numpy's words past the first twist and the state's end", () => {
    const next = mersenneTwister(5489);
    const words = Array.from({ length: 2000 }, next);
    assert.deepEqual(
      [399, 623, 624, 1999].map((at) => words[at]),
      [3938991454, 4020325887, 4178893912, 3949147603],
    );
  });
  it("masks each word and draws again past max, without a draw for max 0", () => {
    const words = [0b1110, 0b0111, 0b0101];
    const next = (): number => words.shift() ?? 0;
    assert.equal(boundedIndex(next, 5), 5, "14 & 7 = 6 is past 5, 7 & 7 = 7 too, then 5");
    assert.equal(
      boundedIndex(() => assert.fail("no draw"), 0),
      0,
    );
    assert.equal(
      boundedIndex(() => MAX_SEED, 1),
      1,
    );
  });
});

describe("roundHalfEven, sampleSize, sampleSeed and sampleFits", () => {
  it("rounds as Python's round does", () => {
    const cases: [number, number][] = [
      [0.5, 0],
      [1.5, 2],
      [2.5, 2],
      [2.4999, 2],
      [2.6, 3],
      [7, 7],
      [0, 0],
    ];
    cases.forEach(([value, rounded]) => assert.equal(roundHalfEven(value), rounded, String(value)));
  });
  it("reads a whole number as n and another as frac", () => {
    assert.equal(sampleSize(3, 10, false), 3);
    assert.equal(sampleSize(0, 10, false), 0);
    assert.equal(sampleSize(10, 10, false), 10);
    assert.equal(sampleSize(0.25, 10, false), 2, "2.5 rounds to even");
    assert.equal(sampleSize(0.35, 10, false), 4, "0.35 * 10 is 3.5 in binary: rounds to even");
    assert.equal(sampleSize(0.45, 10, false), 4, "0.45 * 10 is 4.5: rounds to even");
    assert.equal(sampleSize(2.5, 4, true), 10, "upsampling with replacement");
    assert.equal(sampleSize(25, 10, true), 25);
    assert.equal(sampleSize(0.5, 0, false), 0);
    assert.equal(sampleSize(0, 0, false), 0);
  });
  it("refuses what pandas and numpy refuse", () => {
    [
      [-1, 10, false],
      [-0.5, 10, true],
      [11, 10, false],
      [1.5, 10, false],
      [1, 0, true],
      [Number.NaN, 10, false],
      [Number.POSITIVE_INFINITY, 10, true],
    ].forEach(([size, rows, replace]) => assert.equal(sampleSize(Number(size), Number(rows), replace === true), NUM_ERROR, String([size, rows, replace])));
  });
  it("truncates a seed within numpy's range", () => {
    assert.equal(sampleSeed(1.75), 1);
    assert.equal(sampleSeed(0), 0);
    assert.equal(sampleSeed(MAX_SEED + 0.5), MAX_SEED);
    assert.equal(sampleSeed(MAX_SEED + 1), NUM_ERROR);
    assert.equal(sampleSeed(-1), NUM_ERROR);
  });
  it("sizes a sample against the sheet, the header counted", () => {
    assert.ok(sampleFits(MAX_TABLE_CELLS, 1, false));
    assert.ok(!sampleFits(MAX_TABLE_CELLS, 1, true));
    assert.ok(!sampleFits(MAX_TABLE_CELLS, 2, false));
  });
});

describe("SAMPLE in a sheet: #1411's example and pandas' rows", () => {
  it("keeps the header above pandas' rows for the seed", () => {
    assert.deepEqual(spilledBeside("=SAMPLE(A1:B11,4,1,FALSE,TRUE)", TEN_ROWS), [["i", "v"], ...rowsOf([2, 9, 6, 4])]);
    assert.deepEqual(spilledBeside("=SAMPLE(A2:B11,5,1,TRUE)", TEN_ROWS), rowsOf([5, 8, 9, 5, 0]));
    assert.deepEqual(spilledBeside("=SAMPLE(A2:B11,0.25,1)", TEN_ROWS), rowsOf([2, 9]));
  });
  it("answers the header alone, or #CALC!, for no rows", () => {
    assert.deepEqual(spilledBeside("=SAMPLE(A1:B11,0,1,,TRUE)", TEN_ROWS), [["i", "v"]]);
    assert.deepEqual(spilledBeside("=SAMPLE(A2:B11,0,1)", TEN_ROWS), [["#CALC!"]]);
  });
  it("refuses sizes and seeds out of range, and passes on errors", () => {
    const expected: [string, string][] = [
      ["=SAMPLE(A2:B11,11,1)", "#NUM!"],
      ["=SAMPLE(A2:B11,-1,1)", "#NUM!"],
      ["=SAMPLE(A2:B11,1.5,1)", "#NUM!"],
      ["=SAMPLE(A2:B11,2,-1)", "#NUM!"],
      ["=SAMPLE(A2:B11,2,4294967296)", "#NUM!"],
      ['=SAMPLE(A2:B11,"x",1)', "#VALUE!"],
      ['=SAMPLE(A2:B11,2,"x")', "#VALUE!"],
      ['=SAMPLE(A2:B11,2,1,"x")', "#VALUE!"],
      ['=SAMPLE(A2:B11,2,1,FALSE,"x")', "#VALUE!"],
      ["=SAMPLE(A2:B11,NA(),1)", "#N/A"],
      ["=SAMPLE(A2:B11,2,1/0)", "#DIV/0!"],
    ];
    expected.forEach(([formula, error]) => assert.deepEqual(spilledBeside(formula, TEN_ROWS), [[error]], formula));
  });
  it("holds still from one calculation to the next with the seed left out", () => {
    const data = TEN_ROWS.map((row, r) => [...row, "", r === 0 ? "=SAMPLE(A2:B11,3)" : ""].map((v) => ({ v })));
    const calculated = (): string => JSON.stringify(new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }])[0]?.data);
    const first = calculated();
    assert.equal(calculated(), first);
    assert.ok(!first.includes("#"), first);
  });
});

const baseSeed = Number(process.env["SAMPLE_SEED"] ?? Date.now() % 1_000_000);
const ROUNDS = 200;
const ROWS = 50;
const DRAWN = 10;

describe(`SAMPLE's rows over generated seeds (seed ${baseSeed})`, () => {
  it("draws distinct rows of the table, the same for the same seed and others for another", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: ROUNDS }).forEach(() => {
      const seed = Math.floor(random() * (MAX_SEED + 1));
      const drawn = sampledRows(ROWS, DRAWN, false, seed);
      assert.equal(new Set(drawn).size, DRAWN, `seed ${baseSeed}: ${seed}`);
      assert.ok(
        drawn.every((row) => Number.isInteger(row) && row >= 0 && row < ROWS),
        `seed ${baseSeed}: ${seed}`,
      );
      assert.deepEqual(sampledRows(ROWS, DRAWN, false, seed), drawn, `seed ${baseSeed}: ${seed}`);
      assert.notDeepEqual(sampledRows(ROWS, DRAWN, false, (seed + 1) % (MAX_SEED + 1)), drawn, `seed ${baseSeed}: ${seed}`);
      assert.deepEqual(sampledRows(ROWS, ROWS, false, seed).slice(0, DRAWN), drawn, `seed ${baseSeed}: a prefix of the whole permutation`);
    });
  });
});

/** Pearson's chi-square of `counts` against an equal share of their total. */
function chiSquare(counts: readonly number[]): number {
  const expected = counts.reduce((sum, count) => sum + count, 0) / counts.length;
  return counts.reduce((sum, count) => sum + (count - expected) ** 2 / expected, 0);
}

// chi-square's 0.999 quantile for 19 degrees of freedom (scipy.stats.chi2.ppf(0.999, 19)).
const CHI_SQUARE_19_AT_999 = 43.82;
const UNIFORM_ROWS = 20;
const UNIFORM_SEEDS = 4000;

/** How often each row is drawn over the seeds 0 to UNIFORM_SEEDS - 1. */
function inclusionCounts(size: number, replace: boolean): number[] {
  const counts = Array.from({ length: UNIFORM_ROWS }, () => 0);
  Array.from({ length: UNIFORM_SEEDS }, (_seed, seed) => sampledRows(UNIFORM_ROWS, size, replace, seed)).forEach((rows) =>
    rows.forEach((row) => {
      counts[row] = (counts[row] ?? 0) + 1;
    }),
  );
  return counts;
}

describe("SAMPLE's rows are uniform over seeds 0 to 3999", () => {
  it("includes each row equally often without replacement", () => {
    assert.ok(chiSquare(inclusionCounts(5, false)) < CHI_SQUARE_19_AT_999);
  });
  it("draws each row equally often with replacement", () => {
    assert.ok(chiSquare(inclusionCounts(5, true)) < CHI_SQUARE_19_AT_999);
  });
});
