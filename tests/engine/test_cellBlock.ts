// A table argument reaching past the sheet is kept as its stored cells (cellBlock.ts): its complete rows, first
// error, height and rows must be those of the same block laid out cell by cell. The generated check compares
// the two forms; rerun one seed with CELL_BLOCK_SEED=<seed>. The listwise functions then answer a block of
// billions of blank places at once, where laying it out threw RangeError.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { distanceMatrix } from "../../src/engine/functions/clustering-table-math.ts";
import { EUCLIDEAN } from "../../src/engine/functions/distance-metrics-math.ts";
import { blockCompleteRows, blockFirstError, blockHeight, blockRow } from "../../src/engine/functions/cellBlock.ts";
import { alignedRows, completeRows, isTooLargeToLayOut, sideBySide, type CompleteRows } from "../../src/engine/functions/completeRows.ts";
import type { SparseGrid } from "../../src/engine/sparseCells.ts";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, REF_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellArray, CellValue } from "../../src/engine/types.ts";
import { valuesOn } from "./formulaAnswers.ts";
import { AT_ONCE } from "./rawCellSheets.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["CELL_BLOCK_SEED"] ?? 4242);
const TRIALS = 400;
const MAX_SIDE = 5;
// How often a blank cell inside the stored corner is kept as a stored "" rather than left out.
const KEEP_BLANK_CHANCE = 0.5;
const CELLS: readonly CellValue[] = [1, -2.5, 0, 7, "", "x", true, false, NA_ERROR, DIV_ZERO_ERROR];

const side = (random: Random): number => 1 + Math.floor(random() * MAX_SIDE);

/** A block laid out cell by cell, and the same block kept sparsely: cells past an inner corner are blank and
 *  not kept, and a blank cell inside it is kept or not at random. */
function blockPair(random: Random): { dense: CellArray; sparse: SparseGrid } {
  const [rows, columns] = [side(random), side(random)];
  const [innerRows, innerColumns] = [Math.floor(random() * (rows + 1)), Math.floor(random() * (columns + 1))];
  const dense = Array.from({ length: rows }, (_, row) =>
    Array.from({ length: columns }, (_, column) => (row < innerRows && column < innerColumns ? pick(random, CELLS) : "")),
  );
  const kept = dense.flatMap((cells, row) =>
    cells.flatMap((cell, column) =>
      row < innerRows && column < innerColumns && (cell !== "" || random() < KEEP_BLANK_CHANCE) ? [{ place: row * columns + column, cell }] : [],
    ),
  );
  return { dense, sparse: { size: rows * columns, columns, places: kept.map(({ place }) => place), values: kept.map(({ cell }) => cell) } };
}

describe("a table argument kept as its stored cells", () => {
  it("reads as the same block laid out cell by cell", () => {
    forTrials(SEED, TRIALS, (random) => {
      const { dense, sparse } = blockPair(random);
      const label = `seed ${SEED}: ${JSON.stringify(dense)}`;
      assert.equal(blockHeight(sparse), blockHeight(dense), label);
      assert.equal(blockFirstError(sparse), blockFirstError(dense), label);
      [0, 1, dense.length + 1].forEach((skipped) => assert.deepEqual(blockCompleteRows(sparse, skipped), blockCompleteRows(dense, skipped), label));
      dense.forEach((_, row) => assert.deepEqual(blockRow(sparse, row), blockRow(dense, row), label));
    });
  });

  it("keeps a row only when every place of it holds a number", () => {
    const sparse: SparseGrid = { size: 6, columns: 3, places: [0, 1, 2, 3, 5], values: [1, 2, 3, 4, 6] };
    assert.deepEqual(blockCompleteRows(sparse), { rows: [[1, 2, 3]], kept: [0], height: 2, width: 3 });
    assert.deepEqual(blockCompleteRows({ ...sparse, values: [1, "2", 3, 4, 6] }), { rows: [], kept: [], height: 2, width: 3 });
  });

  it("answers the first error in reading order, below the rows left out only", () => {
    const sparse: SparseGrid = { size: 6, columns: 3, places: [1, 4], values: [VALUE_ERROR, REF_ERROR] };
    assert.equal(blockFirstError(sparse), VALUE_ERROR);
    assert.equal(blockCompleteRows(sparse), VALUE_ERROR);
    assert.equal(blockCompleteRows(sparse, 1), REF_ERROR);
  });

  it("reads a block with no rows left, or no place kept, as no complete row", () => {
    const empty: SparseGrid = { size: 6, columns: 3, places: [], values: [] };
    assert.deepEqual(blockCompleteRows(empty), { rows: [], kept: [], height: 2, width: 3 });
    assert.deepEqual(blockCompleteRows(empty, 2), { rows: [], kept: [], height: 0, width: 0 });
    assert.deepEqual(blockCompleteRows(empty, 5), { rows: [], kept: [], height: 0, width: 0 });
    assert.deepEqual(blockCompleteRows({ size: 0, columns: 0, places: [], values: [] }), { rows: [], kept: [], height: 0, width: 0 });
    assert.deepEqual(blockRow(empty, 1), ["", "", ""]);
  });

  it("reads billions of blank places from the few kept", AT_ONCE, () => {
    const [rows, columns] = [262_144, 16_384];
    const sparse: SparseGrid = { size: rows * columns, columns, places: [columns, columns + 1], values: [1, 2] };
    assert.equal(blockHeight(sparse), rows);
    assert.deepEqual(blockCompleteRows(sparse), { rows: [], kept: [], height: rows, width: columns });
  });
});

const ERROR_FREE = CELLS.filter((cell) => !isSpreadsheetErrorValue(cell));

/** A table of `height` rows and `width` columns drawn from cells holding no error. */
const errorFreeTable = (random: Random, height: number, width: number): CellArray =>
  Array.from({ length: height }, () => Array.from({ length: width }, () => pick(random, ERROR_FREE)));

describe("an answer laid out on a table's rows", () => {
  it("is #NUM! past the cells that can be laid out, and built below them", () => {
    const tall: CompleteRows = { rows: [[1]], kept: [0], height: 1_048_576, width: 1 };
    assert.equal(alignedRows([[1, 2]], { ...tall, height: 262_144 }, 16_384), NUM_ERROR);
    assert.ok(isTooLargeToLayOut(2 ** 14, 2 ** 13 + 1));
    assert.ok(!isTooLargeToLayOut(2 ** 14, 2 ** 13));
    assert.deepEqual(alignedRows([[7]], { ...tall, height: 2 }, 1), [[7], [""]]);
  });
});

describe("DISTANCE.MATRIX's square laid out on both tables' rows", () => {
  it("is refused before any row is widened", () => {
    const tall: CompleteRows = { rows: [[1]], kept: [0], height: 262_144, width: 1 };
    const unread: CompleteRows = {
      ...tall,
      get kept(): number[] {
        throw new Error("the other table's rows were read before the size was checked");
      },
    };
    assert.equal(distanceMatrix(tall, unread, EUCLIDEAN), NUM_ERROR);
  });
});

describe("a block too large to lay out", () => {
  it("answers no complete row as such, and #NUM! for a complete one", () => {
    const [rows, columns] = [262_144, 16_384];
    const blank: SparseGrid = { size: rows * columns, columns, places: [], values: [] };
    assert.deepEqual(blockCompleteRows(blank), { rows: [], kept: [], height: rows, width: columns });
    const filledRow: SparseGrid = { ...blank, places: Array.from({ length: columns }, (_, place) => place), values: Array.from({ length: columns }, () => 1) };
    assert.equal(blockCompleteRows(filledRow), NUM_ERROR);
    assert.equal(blockCompleteRows({ ...filledRow, values: [VALUE_ERROR, ...filledRow.values.slice(1)] }), VALUE_ERROR);
  });

  it("measures the whole block, its header included, against the cap", () => {
    const columns = 16_384;
    const twoDataRows = { columns, places: Array.from({ length: 2 * columns }, (_, at) => columns + at), values: Array.from({ length: 2 * columns }, () => 1) };
    const block = (rows: number): SparseGrid => ({ ...twoDataRows, size: rows * columns });
    const within = blockCompleteRows(block(8_192), 1);
    assert.ok(!isSpreadsheetErrorValue(within) && within.rows.length === 2);
    assert.equal(blockCompleteRows(block(8_193), 1), NUM_ERROR);
  });
});

describe("two tables side by side", () => {
  it("keeps the rows complete in both, as the tables joined cell by cell would", () => {
    forTrials(SEED, TRIALS, (random) => {
      const height = Math.floor(random() * MAX_SIDE);
      const [left, right] = [errorFreeTable(random, height, side(random)), errorFreeTable(random, height, side(random))];
      const [leftRows, rightRows, joined] = [left, right, left.map((row, index) => [...row, ...(right[index] ?? [])])].map(completeRows);
      assert.ok(leftRows && rightRows && !isSpreadsheetErrorValue(leftRows) && !isSpreadsheetErrorValue(rightRows));
      assert.deepEqual(sideBySide(leftRows, rightRows), joined, `seed ${SEED}: ${JSON.stringify([left, right])}`);
    });
  });
});

const HUGE = "S!A1:XFD262144";

describe("the listwise functions over a reference of billions of blank places", () => {
  it("answer as over a small blank block, at once", AT_ONCE, () => {
    const answers = valuesOn(
      [{ name: "S", data: [[{ v: "" }]] }],
      [
        `=PCA(${HUGE})`,
        `=FACTOR.ANALYSIS(${HUGE},1)`,
        `=KMEANS(${HUGE},2)`,
        `=PLS(${HUGE},${HUGE},1)`,
        `=NMF(${HUGE},1)`,
        `=SCALE(${HUGE},"minmax")`,
        `=CONVEXHULL(${HUGE})`,
        `=KMEANS({1;2},1,,${HUGE})`,
        `=POLYFEATURES(${HUGE},2)`,
        `=SPLINEFEATURES(${HUGE},3,2)`,
        `=CLUSTERS(${HUGE},2)`,
      ],
    );
    const expected = [
      DIV_ZERO_ERROR,
      DIV_ZERO_ERROR,
      NUM_ERROR,
      DIV_ZERO_ERROR,
      NUM_ERROR,
      NUM_ERROR,
      VALUE_ERROR,
      VALUE_ERROR,
      NUM_ERROR,
      NUM_ERROR,
      NUM_ERROR,
    ];
    assert.deepEqual(
      answers,
      expected.map((error) => error.code),
    );
  });

  it("refuse an answer too large to lay out, before building it", AT_ONCE, () => {
    const answers = valuesOn([{ name: "S", data: [[{ v: 1 }]] }], ["=SUM(DISTANCE.MATRIX(S!A1:A16384))", "=SUM(DISTANCE.MATRIX(S!A1:A100))"]);
    assert.deepEqual(answers, [NUM_ERROR.code, 0]);
  });

  it("read the rows inside the sheet as a reference ending there reads them", AT_ONCE, () => {
    const data = [[{ v: "a" }, { v: "b" }], ...[1, 2, 4, 7, 11].map((value) => [{ v: value }, { v: value * value - 3 }])];
    const pairs = [
      ['=SUM(ABS(PCA(S!A1:B1048576,1,TRUE,"loadings",TRUE)))', '=SUM(ABS(PCA(S!A1:B6,1,TRUE,"loadings",TRUE)))'],
      ['=TEXTJOIN(",",TRUE,PCA(S!A1:B1048576,1,TRUE,"loadings",TRUE))', '=TEXTJOIN(",",TRUE,PCA(S!A1:B6,1,TRUE,"loadings",TRUE))'],
      ['=SUM(SCALE(S!A2:B1048576,"minmax"))', '=SUM(SCALE(S!A2:B6,"minmax"))'],
      ["=SUM(ABS(PLS(S!A2:A1048576,S!B2:B1048576,1)))", "=SUM(ABS(PLS(S!A2:A6,S!B2:B6,1)))"],
    ];
    pairs.forEach(([huge = "", small = ""]) => {
      const [hugeAnswer, smallAnswer] = valuesOn([{ name: "S", data }], [huge, small]);
      assert.deepEqual(hugeAnswer, smallAnswer, huge);
    });
  });
});
