// numpy's means and spreads down axis 0, as scikit-learn's PLS and CCA centre and scale a block, to the bit:
// fixtures/numpy-axis-reference.json, from tests/tools/generate_numpy_axis_reference.py, holds tables on which numpy's
// order (pairwise for one column, row by row for several) changes a mean or a spread.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { numpyColumnMeans, numpyColumnStds } from "../../src/engine/functions/numpyColumns.ts";
import { transpose } from "../../src/engine/functions/linear-algebra-math.ts";
import { field, isMatrix, isNumbers } from "./fixtureGuards.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";

interface AxisCase {
  table: number[][];
  means: number[];
  spreads: number[];
}

const isAxisCase = (value: unknown): value is AxisCase =>
  isObject(value) && isMatrix(field(value, "table")) && isNumbers(field(value, "means")) && isNumbers(field(value, "spreads"));

const CASES = referenceCases("numpy-axis-reference.json", isAxisCase);
const LARGEST = Number.MAX_VALUE;

/** The table's columns less numpy's means, as scikit-learn centres them before taking the spread. */
const centredColumns = (columns: number[][], means: number[]): number[][] => columns.map((column, index) => column.map((value) => value - (means[index] ?? 0)));

describe("numpy's column means and spreads", () => {
  it("answers numpy's means and ddof-1 spreads of the centred columns, to the bit, at every width", () => {
    CASES.forEach(({ table, means, spreads }, index) => {
      const columns = transpose(table);
      const engineMeans = numpyColumnMeans(columns);
      assert.deepEqual(engineMeans, means, `case ${index} means`);
      assert.deepEqual(numpyColumnStds(centredColumns(columns, engineMeans), 1), spreads, `case ${index} spreads`);
    });
  });

  it("covers one, two and three columns, and runs past numpy's block of 128", () => {
    const widths = new Set(CASES.map(({ table }) => table[0]?.length));
    [1, 2, 3].forEach((width) => assert.ok(widths.has(width), `width ${width}`));
    assert.ok(CASES.some(({ table }) => table.length > 128));
  });

  it("adds a lone column pairwise: four 2^52 and four 2^52+2 average 2^52+1, where adding from the top loses the 1", () => {
    const column = [...Array<number>(4).fill(2 ** 52), ...Array<number>(4).fill(2 ** 52 + 2)];
    assert.deepEqual(numpyColumnMeans([column]), [2 ** 52 + 1]);
    assert.deepEqual(numpyColumnMeans([column, column.map(() => 0)]), [2 ** 52, 0]);
  });

  it("keeps a mean past the largest double, and a column of one repeated value exactly", () => {
    assert.deepEqual(numpyColumnMeans([[LARGEST, LARGEST]]), [LARGEST]);
    assert.deepEqual(numpyColumnMeans([[LARGEST, LARGEST / 2, LARGEST]]), [(LARGEST / 3) * 2.5]);
    assert.deepEqual(
      numpyColumnMeans([
        [0.1, 0.1, 0.1],
        [LARGEST, LARGEST / 2, LARGEST],
      ]),
      [0.1, (LARGEST / 3) * 2.5],
    );
  });

  it("takes a spread about the column's own mean, summed in the same order: ±1 about 2^52+1 alone, 0 and 2 about 2^52 beside a second column", () => {
    const column = [...Array<number>(4).fill(2 ** 52), ...Array<number>(4).fill(2 ** 52 + 2)];
    assert.deepEqual(numpyColumnStds([column], 1), [Math.sqrt(8 / 7)]);
    assert.deepEqual(numpyColumnStds([column, column], 1), [Math.sqrt(16 / 7), Math.sqrt(16 / 7)]);
  });

  it("answers no columns for none, NaN for an empty column at every width, and an infinite spread for a column no longer than ddof", () => {
    assert.deepEqual(numpyColumnMeans([]), []);
    assert.deepEqual(numpyColumnStds([], 1), []);
    assert.deepEqual(numpyColumnStds([[]], 1), [NaN]);
    assert.deepEqual(numpyColumnStds([[], []], 1), [NaN, NaN]);
    assert.deepEqual(numpyColumnStds([[1, 2]], 3), [Infinity]);
    assert.deepEqual(
      numpyColumnStds(
        [
          [1, 2],
          [3, 5],
        ],
        2,
      ),
      [Infinity, Infinity],
    );
  });
});
