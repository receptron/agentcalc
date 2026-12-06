// A sparse read put back in rows, and the database and criteria tables built from it: every place no
// row lists is blank, so the rows listed plus blanks everywhere else are the range read whole.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { rowCountOf, rowsOfSparse } from "../../src/engine/sparseRows.ts";
import type { SparseGrid } from "../../src/engine/sparseCells.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { blankRecordsMeeting, denseDatabase, everyRecord, sparseCriteria, sparseDatabase } from "../../src/engine/functions/databaseTables.ts";
import { matchingRecords, type RecordTest } from "../../src/engine/functions/database-math.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const grid = (columns: number, rows: number, kept: [number, CellValue][]): SparseGrid => ({
  size: columns * rows,
  columns,
  places: kept.map(([place]) => place),
  values: kept.map(([, value]) => value),
});

describe("rowsOfSparse", () => {
  it("puts each kept cell at its row and column, a gap between kept cells blank", () => {
    assert.deepEqual(
      rowsOfSparse(
        grid(3, 4, [
          [0, "k"],
          [2, "v"],
          [7, 5],
        ]),
      ),
      [["k", "", "v"], [], ["", 5]],
    );
  });
  it("lists no row for a read that kept nothing, or a range without columns", () => {
    assert.deepEqual(rowsOfSparse(grid(3, 4, [])), []);
    assert.deepEqual(rowsOfSparse({ size: 0, columns: 0, places: [1], values: [1] }), []);
  });
  it("keeps a kept blank and an error as they were read", () => {
    const error = { code: "#N/A" };
    assert.deepEqual(
      rowsOfSparse(
        grid(2, 2, [
          [1, ""],
          [3, error],
        ]),
      ),
      [
        ["", ""],
        ["", error],
      ],
    );
  });
  it("counts the range's rows from its size", () => {
    assert.equal(rowCountOf(grid(16_384, 1_048_576, [])), 1_048_576);
    assert.equal(rowCountOf({ size: 0, columns: 0, places: [], values: [] }), 0);
  });
});

/** A dense grid with blanks, and a sparse read of it that keeps a random prefix of each row. */
function denseAndSparse(random: Random): { dense: CellValue[][]; sparse: SparseGrid } {
  const [rows, columns] = [1 + Math.floor(random() * 6), 1 + Math.floor(random() * 5)];
  const dense = Array.from({ length: rows }, () => Array.from({ length: columns }, (): CellValue => ""));
  const keptRows = Math.floor(random() * (rows + 1));
  const kept: [number, CellValue][] = [];
  dense.slice(0, keptRows).forEach((cells, row) => {
    const keptColumns = Math.floor(random() * (columns + 1));
    cells.slice(0, keptColumns).forEach((_cell, col) => {
      const value = pick<CellValue>(random, ["", 1, "a", true, 0]);
      cells[col] = value;
      kept.push([row * columns + col, value]);
    });
  });
  return { dense, sparse: grid(columns, rows, kept) };
}

const padded = (rows: CellValue[][], rowCount: number, columns: number): CellValue[][] =>
  Array.from({ length: rowCount }, (_, row) => Array.from({ length: columns }, (_cell, col) => rows[row]?.[col] ?? ""));

describe("generated sparse reads", () => {
  const SEEDS = 500;
  it(`rowsOfSparse, padded with blanks, is the range read whole (seeds 0–${SEEDS - 1})`, () => {
    Array.from({ length: SEEDS }, (_, seed) => seed).forEach((seed) => {
      const { dense, sparse } = denseAndSparse(seededRandom(seed));
      assert.deepEqual(padded(rowsOfSparse(sparse), dense.length, sparse.columns), dense, `seed ${seed}`);
    });
  });
  it("the sparse database lists the dense records less the blank ones it counts", () => {
    Array.from({ length: SEEDS }, (_, seed) => seed).forEach((seed) => {
      const { dense, sparse } = denseAndSparse(seededRandom(seed));
      if (dense.length < 2) return;
      const table = sparseDatabase(sparse);
      const whole = denseDatabase(dense);
      assert.deepEqual(table.labels, whole.labels, `seed ${seed}`);
      assert.deepEqual(padded(everyRecord(table), whole.records.length, sparse.columns), whole.records, `seed ${seed}`);
    });
  });
});

describe("sparseDatabase", () => {
  it("pads the labels to the range's width and counts the blank records below the sheet", () => {
    const table = sparseDatabase(
      grid(4, 1_048_576, [
        [0, "k"],
        [1, "v"],
        [4, "a"],
        [5, 1],
      ]),
    );
    assert.deepEqual(table.labels, ["k", "v", "", ""]);
    assert.deepEqual(table.records, [["a", 1]]);
    assert.equal(table.blankRecords, 1_048_574);
  });
  it("reads a range whose label row is past the sheet as blank labels over blank records", () => {
    assert.deepEqual(sparseDatabase(grid(2, 3, [])), { labels: ["", ""], records: [], blankRecords: 2 });
  });
  it("counts no blank record for a range of one row", () => {
    assert.equal(sparseDatabase(grid(2, 1, [[0, "k"]])).blankRecords, 0);
  });
});

describe("sparseCriteria", () => {
  it("adds one blank row standing for the rows past the sheet", () => {
    assert.deepEqual(
      sparseCriteria(
        grid(2, 9, [
          [0, "k"],
          [2, ">1"],
        ]),
      ),
      [["k"], [">1"], []],
    );
  });
  it("adds none when every row is inside the sheet", () => {
    assert.deepEqual(
      sparseCriteria(
        grid(1, 2, [
          [0, "k"],
          [1, "a"],
        ]),
      ),
      [["k"], ["a"]],
    );
  });
  it("keeps a blank label row when the whole range is past the sheet", () => {
    assert.deepEqual(sparseCriteria(grid(3, 5, [])), [[], []]);
  });
});

describe("blankRecordsMeeting", () => {
  const always: RecordTest = () => true;
  const firstIsA: RecordTest = (record) => (record[0] ?? "") === "a";
  const table = { labels: ["k"], records: [["a"]], blankRecords: 7 };
  it("counts every blank record when a blank one meets an alternative", () => {
    assert.equal(blankRecordsMeeting(table, [[firstIsA], [always]]), 7);
    assert.equal(blankRecordsMeeting(table, [[]]), 7);
  });
  it("counts none when no alternative lets a blank record through, or there are none", () => {
    assert.equal(blankRecordsMeeting(table, [[firstIsA]]), 0);
    assert.equal(blankRecordsMeeting(table, []), 0);
    assert.equal(blankRecordsMeeting({ ...table, blankRecords: 0 }, [[always]]), 0);
  });
  it("agrees with testing each blank record listed", () => {
    const listed = everyRecord(table);
    const alternatives = [[firstIsA]];
    assert.equal(matchingRecords(listed, alternatives).length - matchingRecords(table.records, alternatives).length, blankRecordsMeeting(table, alternatives));
  });
});
