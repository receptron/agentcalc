// MCD against scikit-learn 1.10's MinCovDet (fixtures/mcd-reference.json, from tests/tools/generate_mcd_reference.py): the raw
// support FastMCD's random starts reach from numpy's RandomState(seed), and the reweighted support, location, covariance and
// distances; then the formula's parts, arguments and refusals.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside, spilledColumnBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { minCovDet, rawMcd, supportSize } from "../../src/engine/functions/mcd-math.ts";
import { mersenneTwister } from "../../src/engine/functions/mt19937.ts";
import type { CellValue } from "../../src/engine/types.ts";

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

/** The raw support matches, except which of the rows tied at its edge (one column) it keeps: numpy's sort order picks that. */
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
const TABLE: CellValue[][] = [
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

const fitOf = (rows: readonly CellValue[][]): ReturnType<typeof minCovDet> =>
  minCovDet(
    rows.filter((row) => row.every((cell) => typeof cell === "number")).map((row) => row.flatMap((cell) => (typeof cell === "number" ? [cell] : []))),
    null,
    mersenneTwister(0),
  );

describe("MCD's parts and arguments", () => {
  it("spills the covariance by default, the location as a row, and columns beside the rows", () => {
    const fit = fitOf(TABLE);
    assert.ok("location" in fit);
    assert.deepEqual(spilledBeside("=MCD(A1:B10)", TABLE), fit.covariance);
    assert.deepEqual(spilledBeside('=MCD(A1:B10, "location")', TABLE), [fit.location]);
    assert.deepEqual(spilledColumnBeside('=MCD(A1:B10, "distance")', TABLE), fit.distances.map(Math.sqrt));
    assert.deepEqual(spilledColumnBeside('=MCD(A1:B10, "support")', TABLE), fit.support);
    const outliers = spilledColumnBeside('=MCD(A1:B10, "OUTLIERS")', TABLE);
    assert.deepEqual(outliers, [false, false, false, false, false, true, false, false, false, false]);
  });

  it("leaves out a row with a blank or text and answers it blank, and takes seed 0 when left out", () => {
    const gapped = TABLE.map((row, at) => (at === 2 ? [row[0] ?? "", "x"] : row));
    const fit = fitOf(gapped);
    assert.ok("location" in fit);
    const distances = spilledColumnBeside('=MCD(A1:B10, "distance")', gapped);
    assert.equal(distances[2], "");
    assert.deepEqual(
      distances.filter((_, at) => at !== 2),
      fit.distances.map(Math.sqrt),
    );
    assert.deepEqual(spilledBeside("=MCD(A1:B10, , 0)", TABLE), spilledBeside("=MCD(A1:B10)", TABLE));
  });

  it("refuses a bad part, seed or fraction, too few rows and a singular support", () => {
    assert.deepEqual(spilledBeside('=MCD(A1:B10, "centre")', TABLE), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside("=MCD(A1:B10, , -1)", TABLE), [["#NUM!"]]);
    assert.deepEqual(spilledBeside("=MCD(A1:B10, , , 0)", TABLE), [["#NUM!"]]);
    assert.deepEqual(spilledBeside("=MCD(A1:B10, , , 1.5)", TABLE), [["#NUM!"]]);
    assert.deepEqual(spilledBeside("=MCD(A1:B1)", TABLE), [["#NUM!"]]);
    // 0.2 of ten rows is a support of two points in two columns: its covariance is singular.
    assert.deepEqual(spilledBeside("=MCD(A1:B10, , , 0.2)", TABLE), [["#NUM!"]]);
    assert.deepEqual(spilledBeside("=MCD(A1:B10, , NA())", TABLE), [["#N/A"]]);
  });
});
