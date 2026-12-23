// MCD against scikit-learn 1.10's MinCovDet (fixtures/mcd-reference.json, from tests/tools/generate_mcd_reference.py): the raw
// support FastMCD's random starts reach from numpy's RandomState(seed), and the reweighted support, location, covariance and
// distances; then the formula's parts, arguments and refusals.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside, spilledColumnBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { minCovDet, rawMcd, REWEIGHT_TAIL, supportSize } from "../../src/engine/functions/mcd-math.ts";
import { mersenneTwister } from "../../src/engine/functions/mt19937.ts";
import { permutation } from "../../src/engine/functions/sample-math.ts";
import type { StoredCellValue } from "../../src/engine/types.ts";
import { chiSquareUpperQuantile } from "../../src/engine/functions/distribution-families-math.ts";
import { nearest } from "../../src/engine/functions/mcd-cstep-math.ts";
import { supportLogDeterminant } from "../../src/engine/functions/mcd-precision-math.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";

// The engine sums in another order than numpy; a near-singular covariance of a few rows magnifies that in the distances.
const VALUE_TOLERANCE = 1e-9;

interface McdCase {
  rows: number[][];
  seed: number;
  fraction: number | null;
  rawSupport: boolean[];
  rawEdgeTies: number[];
  support: boolean[];
  location: number[];
  covariance: number[][];
  distances: number[];
}

const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((item) => typeof item === "number");
const isFlags = (value: unknown): value is boolean[] => Array.isArray(value) && value.every((item) => typeof item === "boolean");
const isNumberRows = (value: unknown): value is number[][] => Array.isArray(value) && value.every(isNumbers);

const isMcdCase = (value: unknown): value is McdCase =>
  typeof value === "object" &&
  value !== null &&
  isNumberRows(Reflect.get(value, "rows")) &&
  typeof Reflect.get(value, "seed") === "number" &&
  (Reflect.get(value, "fraction") === null || typeof Reflect.get(value, "fraction") === "number") &&
  isFlags(Reflect.get(value, "rawSupport")) &&
  isNumbers(Reflect.get(value, "rawEdgeTies")) &&
  isFlags(Reflect.get(value, "support")) &&
  isNumbers(Reflect.get(value, "location")) &&
  isNumberRows(Reflect.get(value, "covariance")) &&
  isNumbers(Reflect.get(value, "distances"));

const near = (actual: readonly number[], expected: readonly number[], label: string): void => {
  assert.equal(actual.length, expected.length, label);
  actual.forEach((value, at) => {
    const reference = expected[at] ?? Number.NaN;
    assert.ok(Math.abs(value - reference) <= VALUE_TOLERANCE * Math.max(1, Math.abs(reference)), `${label}[${at}]: ${value} vs ${reference}`);
  });
};

const label = ({ rows, seed, fraction }: McdCase): string => `${rows.length}×${rows[0]?.length ?? 0} seed ${seed} fraction ${String(fraction)}`;

/** The raw support matches, except which of the rows tied at its edge (one column) it keeps: numpy's sort order picks that, the
 *  engine the rows met first. */
function checkRaw(reference: McdCase): void {
  const raw = rawMcd(reference.rows, supportSize(reference.rows.length, reference.rows[0]?.length ?? 0, reference.fraction), mersenneTwister(reference.seed));
  assert.ok("support" in raw, label(reference));
  const tied = new Set(reference.rawEdgeTies);
  const count = (flags: readonly boolean[]): number => flags.filter((flag, row) => flag && tied.has(row)).length;
  assert.deepEqual(
    raw.support.filter((_, row) => !tied.has(row)),
    reference.rawSupport.filter((_, row) => !tied.has(row)),
    label(reference),
  );
  assert.equal(count(raw.support), count(reference.rawSupport), label(reference));
  const keptTies = reference.rawEdgeTies.filter((row) => raw.support[row]);
  assert.deepEqual(keptTies, reference.rawEdgeTies.slice(0, keptTies.length), `${label(reference)} keeps the earlier tied rows`);
}

function checkFit(reference: McdCase): void {
  const fit = minCovDet(reference.rows, reference.fraction, mersenneTwister(reference.seed));
  assert.ok("location" in fit, label(reference));
  assert.deepEqual(fit.support, reference.support, label(reference));
  near(fit.location, reference.location, `${label(reference)} location`);
  near(fit.covariance.flat(), reference.covariance.flat(), `${label(reference)} covariance`);
  near(fit.distances, reference.distances, `${label(reference)} distances`);
}

const cases = referenceCases("mcd-reference.json", isMcdCase);

describe("MCD against scikit-learn's MinCovDet", () => {
  cases.forEach((reference) => {
    it(label(reference), () => {
      checkRaw(reference);
      checkFit(reference);
    });
  });

  it("holds a table whose two seeds reach different supports, so a seed that is not followed fails", () => {
    const [first, second] = cases.filter(({ rows, seed }) => rows.length === 60 && (rows[0]?.length ?? 0) === 3 && seed <= 1);
    assert.ok(first && second);
    assert.notDeepEqual(first.rawSupport, second.rawSupport);
  });
});

// A planted outlier in row 6 of a tight cloud.
const TABLE: StoredCellValue[][] = [
  [1.02, 2.11],
  [0.95, 1.98],
  [1.1, 2.03],
  [0.99, 2.2],
  [1.05, 1.9],
  [9, -4],
  [0.9, 2.05],
  [1.07, 2.14],
  [0.97, 1.95],
  [1.01, 2.01],
];

const numbersOf = (rows: readonly StoredCellValue[][]): number[][] =>
  rows.filter((row) => row.every((cell) => typeof cell === "number")).map((row) => row.flatMap((cell) => (typeof cell === "number" ? [cell] : [])));

const fitOf = (rows: readonly StoredCellValue[][], fraction: number | null = null): ReturnType<typeof minCovDet> =>
  minCovDet(numbersOf(rows), fraction, mersenneTwister(0));

const seedCase = (seed: number): McdCase => {
  const found = cases.find(({ rows, seed: caseSeed }) => rows.length === 60 && (rows[0]?.length ?? 0) === 3 && caseSeed === seed);
  assert.ok(found);
  return found;
};

describe("MCD's parts", () => {
  it("spills the covariance by default, the location as a row, and columns beside the rows", () => {
    const fit = fitOf(TABLE);
    assert.ok("location" in fit);
    assert.deepEqual(spilledBeside("=MCD(A1:B10)", TABLE), fit.covariance);
    assert.deepEqual(spilledBeside('=MCD(A1:B10, "location")', TABLE), [fit.location]);
    assert.deepEqual(spilledColumnBeside('=MCD(A1:B10, "distance")', TABLE), fit.distances.map(Math.sqrt));
    assert.deepEqual(spilledColumnBeside('=MCD(A1:B10, "support")', TABLE), fit.support);
    assert.deepEqual(spilledColumnBeside('=MCD(A1:B10, "OUTLIERS")', TABLE), [false, false, false, false, false, true, false, false, false, false]);
  });

  it("follows the seed, and flags outliers by the final distance, apart from the support", () => {
    const cutoff = chiSquareUpperQuantile(REWEIGHT_TAIL, 3);
    [0, 1].forEach((seed) => {
      const reference = seedCase(seed);
      assert.deepEqual(spilledColumnBeside(`=MCD(A1:C60, "support", ${seed})`, reference.rows), reference.support, `seed ${seed}`);
      const flagged = reference.distances.map((distance) => !(distance < cutoff));
      assert.deepEqual(spilledColumnBeside(`=MCD(A1:C60, "outliers", ${seed})`, reference.rows), flagged, `seed ${seed}`);
    });
    const reference = seedCase(0);
    assert.ok(reference.support.some((kept, row) => kept && !(Number(reference.distances[row]) < cutoff)));
  });

  it("leaves out a row with a blank or text and answers it blank, takes seed 0 when left out, and reads a fraction", () => {
    const gapped = TABLE.map((row, at) => (at === 2 ? [row[0] ?? "", "x"] : at === 7 ? ["", row[1] ?? ""] : row));
    const fit = fitOf(gapped);
    assert.ok("location" in fit);
    const distances = spilledColumnBeside('=MCD(A1:B10, "distance")', gapped);
    assert.deepEqual([distances[2], distances[7]], ["", ""]);
    assert.deepEqual(
      distances.filter((_, at) => at !== 2 && at !== 7),
      fit.distances.map(Math.sqrt),
    );
  });

  it("takes seed 0 when left out and reads a fraction, on a table where both change the answer", () => {
    const reference = seedCase(0);
    const answered = spilledBeside('=MCD(A1:C60, "location")', reference.rows)[0] ?? [];
    near(
      answered.flatMap((cell) => (typeof cell === "number" ? [cell] : [])),
      reference.location,
      "default seed",
    );
    assert.notDeepEqual(answered, spilledBeside('=MCD(A1:C60, "location", 1)', reference.rows)[0]);
    const fraction = minCovDet(reference.rows, 0.8, mersenneTwister(0));
    assert.ok("location" in fraction);
    const atFraction = spilledBeside('=MCD(A1:C60, "location", , 0.8)', reference.rows);
    assert.deepEqual(atFraction, [fraction.location]);
    assert.notDeepEqual(atFraction[0], answered);
  });

  it("keeps the earlier row when two tie at a support's edge", () => {
    assert.deepEqual(nearest([0, 1, 1], 2), [0, 1]);
    assert.deepEqual(nearest([1, 1, 0], 2), [0, 2]);
  });
});

const refusingWords = (): number => {
  throw new Error("drew a random word before refusing");
};

const counted = (nextWord: () => number): { next: () => number; calls: () => number } => {
  const tally = { calls: 0 };
  return {
    next: () => {
      tally.calls += 1;
      return nextWord();
    },
    calls: () => tally.calls,
  };
};

// The narrowest p×p covariance past the engine's layout cap of 2^27 cells.
const LAYOUT_WIDTH = Math.floor(Math.sqrt(2 ** 27)) + 1;
// 600 rows at fraction 0.005 keep h = 3 above p = 2, but each 300-row subset's support is ⌈300 · 3 / 600⌉ = 2.
const SUBSET_CASE_ROWS = 600;
const SUBSET_CASE_FRACTION = 0.005;
// fast_mcd takes its subset path from 501 rows; below it, thirty random starts.
const LARGE_PATH_ROWS = 501;
const SMALL_PATH_STARTS = 30;

describe("MCD's refusals", () => {
  it("refuses a bad part, a seed that is not a whole number from 0 to 2^32 − 1, and a fraction outside (0, 1]", () => {
    assert.deepEqual(spilledBeside('=MCD(A1:B10, "centre")', TABLE), [["#VALUE!"]]);
    ["-1", "1.2", "-0.5", "2^32", "2^32 - 0.1"].forEach((seed) => assert.deepEqual(spilledBeside(`=MCD(A1:B10, , ${seed})`, TABLE), [["#NUM!"]], seed));
    assert.equal(typeof spilledBeside("=MCD(A1:B10, , 2^32 - 1)", TABLE)[0]?.[0], "number");
    assert.deepEqual(spilledBeside("=MCD(A1:B10, , , 0)", TABLE), [["#NUM!"]]);
    assert.deepEqual(spilledBeside("=MCD(A1:B10, , , 1.5)", TABLE), [["#NUM!"]]);
    assert.deepEqual(spilledBeside("=MCD(A1:B10, , NA())", TABLE), [["#N/A"]]);
  });

  it("refuses too few rows, a support of p rows or fewer, and singular supports before fitting them", () => {
    assert.deepEqual(spilledBeside("=MCD(A1:B1)", TABLE), [["#NUM!"]]);
    // 0.2 of ten rows is a support of two points in two columns.
    assert.deepEqual(spilledBeside("=MCD(A1:B10, , , 0.2)", TABLE), [["#NUM!"]]);
    const wide = [Array.from({ length: 300 }, (_, at) => at), Array.from({ length: 300 }, (_, at) => at * at)];
    assert.deepEqual(minCovDet(wide, null, refusingWords), NUM_ERROR);
    // A covariance too large to lay out: one row repeated, so the table costs a single row.
    const row = Array.from({ length: LAYOUT_WIDTH }, (_, at) => at);
    assert.deepEqual(
      minCovDet(
        Array.from({ length: LAYOUT_WIDTH + 1 }, () => row),
        null,
        refusingWords,
      ),
      NUM_ERROR,
    );
    assert.deepEqual(
      minCovDet(
        [
          [0, 0],
          [1, 13],
          [2, 26],
        ],
        1,
        mersenneTwister(0),
      ),
      NUM_ERROR,
    );
    assert.deepEqual(minCovDet([[0.1], [0.1], [0.1]], null, mersenneTwister(0)), NUM_ERROR);
    assert.deepEqual(
      minCovDet(
        Array.from({ length: 1000 }, () => [0.1]),
        1,
        mersenneTwister(0),
      ),
      NUM_ERROR,
    );
    assert.deepEqual(
      minCovDet(
        [
          [0, 1e10],
          [1, 1e10 + 1],
          [3, 1e10 + 3],
        ],
        null,
        mersenneTwister(0),
      ),
      NUM_ERROR,
    );
  });
});

describe("MCD's refusals of degenerate supports", () => {
  it("refuses exactly collinear rows at any power-of-two scale", () => {
    const collinear = [...Array.from({ length: 400 }, (_, at) => [at, 100003 * at]), [0, 40001200]];
    [1, 2 ** 476, 2 ** -505].forEach((scale) => {
      const scaled = collinear.map((row) => row.map((value) => value * scale));
      assert.deepEqual(minCovDet(scaled, 1, mersenneTwister(0)), NUM_ERROR, `collinear rows scaled by ${scale}`);
    });
  });

  it("answers two distinct rows at a huge scale, the constant-column test measuring the spread on the column's own scale", () => {
    const fit = minCovDet([[0], [2 ** 476]], 1, mersenneTwister(0));
    assert.ok("support" in fit);
    assert.deepEqual(fit.support, [true, true]);
  });

  it("refuses a subset support of p rows or fewer after the shuffle and before any subset's trials", () => {
    const rows = Array.from({ length: SUBSET_CASE_ROWS }, (_, at) => [at, (at * at) % 7]);
    const shuffleWords = counted(mersenneTwister(0));
    permutation(SUBSET_CASE_ROWS, shuffleWords.next);
    const words = counted(mersenneTwister(0));
    assert.deepEqual(minCovDet(rows, SUBSET_CASE_FRACTION, words.next), NUM_ERROR);
    assert.equal(words.calls(), shuffleWords.calls());
  });

  it("takes a log determinant whose axes one shared scale cannot hold, each axis rescaled by its own power of two", () => {
    const logDet = supportLogDeterminant([
      [5e199, 0],
      [0, 5e-201],
    ]);
    assert.ok(logDet !== null && Math.abs(logDet - Math.log(0.25)) <= VALUE_TOLERANCE);
    const rounded = supportLogDeterminant([
      [2 ** 540, 0],
      [0, 1.4 * 2 ** -534],
    ]);
    assert.ok(rounded !== null && Math.abs(rounded - Math.log(1.4 * 64)) <= VALUE_TOLERANCE);
  });

  it("takes the up-to-500-row path at 500 rows: thirty random starts and no subset shuffle", () => {
    const rows = Array.from({ length: LARGE_PATH_ROWS - 1 }, (_, at) => [at, (at * at) % 13]);
    const startWords = counted(mersenneTwister(0));
    Array.from({ length: SMALL_PATH_STARTS }, () => permutation(rows.length, startWords.next));
    const words = counted(mersenneTwister(0));
    assert.ok("support" in rawMcd(rows, supportSize(rows.length, 2, null), words.next));
    assert.equal(words.calls(), startWords.calls());
  });

  it("refuses a raw covariance numpy's allclose puts at 0 when rows are left out, and answers it when none are", () => {
    const tiny = Array.from({ length: 10 }, (_, at) => [at * 1e-5]);
    assert.deepEqual(minCovDet(tiny, null, mersenneTwister(0)), NUM_ERROR);
    assert.ok("location" in minCovDet(tiny, 1, mersenneTwister(0)));
  });
});
