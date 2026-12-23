// The covariance MAHALANOBIS and the "mahalanobis" metric weigh by is refused as singular when its columns are dependent
// in exact arithmetic, though rounding leaves its elimination a pivot above 0, and when there are no more rows than
// columns, before the covariance is built. Generated cases print their seed; rerun one with MAHALANOBIS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { inverseCovariance } from "../../src/engine/functions/distance-metrics-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { forTrials, type Random } from "./seededRandom.ts";

const MAX_COLUMNS = 4;
const MAX_EXTRA_ROWS = 6;
const VALUE_RANGE = 41;
const TRIALS = 300;

const codeOf = (value: unknown): string | null => (isSpreadsheetErrorValue(value) ? value.code : null);

/** A table of whole numbers, `columns` wide and at least two rows more than its width. */
function wholeTable(random: Random, columns: number): number[][] {
  const height = columns + 2 + Math.floor(random() * MAX_EXTRA_ROWS);
  return Array.from({ length: height }, () => Array.from({ length: columns }, () => Math.floor(random() * VALUE_RANGE) - 20));
}

/** `rows` with one more column, a whole combination of the others plus a constant: dependent in exact arithmetic. */
function withDependentColumn(random: Random, rows: number[][]): number[][] {
  const weights = (rows[0] ?? []).map(() => Math.floor(random() * 7) - 3);
  const offset = Math.floor(random() * VALUE_RANGE);
  return rows.map((row) => [...row, row.reduce((sum, value, k) => sum + value * (weights[k] ?? 0), offset)]);
}

describe("the issue's examples", () => {
  it("answers #NUM! for a column three times another and for three columns of three rows", () => {
    assert.equal(formulaValue("=MAHALANOBIS({0,0;1,3;7,21},{0,0;1,3;7,21})"), "#NUM!");
    assert.equal(formulaValue("=MAHALANOBIS({0,0,0;1,2,3;4,1,7},{0,0,0;1,2,3;4,1,7})"), "#NUM!");
    assert.equal(formulaValue('=INDEX(DISTANCE.MATRIX({0,0;1,3;7,21},,"mahalanobis"),1,2)'), "#NUM!");
  });
  it("keeps #DIV/0! below two rows", () => assert.equal(formulaValue("=MAHALANOBIS({1,2},{1,2})"), "#DIV/0!"));
  it("refuses a table as wide as a sheet's row with two rows at once", { timeout: 10_000 }, () =>
    assert.equal(formulaValue("=INDEX(MAHALANOBIS(SEQUENCE(2,16384),SEQUENCE(2,16384)),1)"), "#NUM!"),
  );
});

describe("inverseCovariance", () => {
  const seed = Number(process.env.MAHALANOBIS_SEED ?? 432);
  it(`refuses a column that is a whole combination of the others (seed ${seed})`, () =>
    forTrials(seed, TRIALS, (random) => {
      const rows = withDependentColumn(random, wholeTable(random, 1 + Math.floor(random() * (MAX_COLUMNS - 1))));
      assert.equal(codeOf(inverseCovariance(rows)), "#NUM!", JSON.stringify(rows));
    }));
  it(`refuses no more rows than columns (seed ${seed})`, () =>
    forTrials(seed, TRIALS, (random) => {
      const columns = 2 + Math.floor(random() * (MAX_COLUMNS - 1));
      const rows = wholeTable(random, columns).slice(0, 2 + Math.floor(random() * (columns - 1)));
      assert.equal(codeOf(inverseCovariance(rows)), "#NUM!", JSON.stringify(rows));
    }));
  it(`inverts a covariance of independent columns (seed ${seed})`, () =>
    forTrials(seed, TRIALS, (random) => {
      const rows = wholeTable(random, 1 + Math.floor(random() * MAX_COLUMNS));
      const rank = matrixRank(rows);
      const answer = inverseCovariance(rows);
      if (rank < (rows[0]?.length ?? 0)) return assert.equal(codeOf(answer), "#NUM!", JSON.stringify(rows));
      assert.ok(Array.isArray(answer), JSON.stringify(rows));
    }));
});

/** The rank of the centred rows in exact arithmetic (whole numbers, eliminated over the rationals as bigints). */
function matrixRank(rows: readonly (readonly number[])[]): number {
  const height = BigInt(rows.length);
  const sums = (rows[0] ?? []).map((_value, column) => rows.reduce((sum, row) => sum + BigInt(row[column] ?? 0), 0n));
  const centred = rows.map((row) => row.map((value, column) => BigInt(value) * height - (sums[column] ?? 0n)));
  return eliminatedRank(centred);
}

function eliminatedRank(matrix: bigint[][]): number {
  const columns = matrix[0]?.length ?? 0;
  return Array.from({ length: columns }).reduce<{ rank: number; rows: bigint[][] }>(
    (state, _unused, column) => {
      const pivotAt = state.rows.findIndex((row, at) => at >= state.rank && (row[column] ?? 0n) !== 0n);
      if (pivotAt < 0) return state;
      const rows = state.rows.map((row) => [...row]);
      [rows[state.rank], rows[pivotAt]] = [rows[pivotAt] ?? [], rows[state.rank] ?? []];
      const pivot = rows[state.rank] ?? [];
      const reduced = rows.map((row, at) =>
        at <= state.rank ? row : row.map((value, k) => value * (pivot[column] ?? 1n) - (pivot[k] ?? 0n) * (row[column] ?? 0n)),
      );
      return { rank: state.rank + 1, rows: reduced };
    },
    { rank: 0, rows: matrix },
  ).rank;
}
