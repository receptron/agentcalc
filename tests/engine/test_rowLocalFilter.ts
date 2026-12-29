// FILTER over row-by-row reads (kept rows, then a filler row standing for every row below) must answer
// as FILTER over the tables written out whole whenever it answers, and decline (undefined) when the
// include filler keeps rows, the shapes differ, or include is wider than one column.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { filterRowLocal } from "../../src/engine/functions/rowLocalFilter.ts";
import { filterTable } from "../../src/engine/functions/array-functions-math.ts";
import type { SparseGrid } from "../../src/engine/sparseCells.ts";
import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { TableShape } from "../../src/engine/arrayExpression.ts";
import { refusesTable } from "../../src/engine/layoutRefusal.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

/** A read of `rows` rows: the first rows kept, the filler row standing for the rest. */
const read = (rows: number, kept: CellValue[][], fillers: CellValue[]): SparseGrid => {
  const values = kept.flat();
  return { size: rows * fillers.length, columns: fillers.length, places: values.map((_, place) => place), values, fillers };
};

const whole = ({ size, columns, values, fillers }: SparseGrid): CellValue[][] =>
  Array.from({ length: size / columns }, (_, row) => (row * columns < values.length ? values.slice(row * columns, (row + 1) * columns) : [...(fillers ?? [])]));

describe("filterRowLocal", () => {
  it("keeps the kept rows the include keeps, and nothing when it keeps none", () => {
    assert.deepEqual(filterRowLocal(read(1000, [[1], [2], [3]], [""]), read(1000, [[true], [false], [true]], [false])), [[1], [3]]);
    assert.equal(filterRowLocal(read(1000, [[1]], [""]), read(1000, [[0]], [0])), null);
  });
  it("answers the first error of include, the filler's coming after every kept row", () => {
    assert.equal(filterRowLocal(read(10, [[1], [2]], [""]), read(10, [[true], [DIV_ZERO_ERROR]], [NA_ERROR])), DIV_ZERO_ERROR);
    assert.equal(filterRowLocal(read(10, [[1], [2]], [""]), read(10, [[true], [false]], [NA_ERROR])), NA_ERROR);
    assert.equal(filterRowLocal(read(10, [[1]], [""]), read(10, [[true]], ["x"])), VALUE_ERROR);
  });
  it("declines a filler that keeps rows, reads of different heights, and an include wider than one column", () => {
    assert.equal(filterRowLocal(read(10, [[1]], [""]), read(10, [[true]], [true])), undefined);
    assert.equal(filterRowLocal(read(10, [[1]], [""]), read(11, [[true]], [false])), undefined);
    assert.equal(filterRowLocal(read(10, [[1, 2]], ["", ""]), read(10, [[true, true]], [false, false])), undefined);
  });
});

// The fewest rows of a sheet's full width that are too large to lay out, and that width.
const [TALL, FULL_WIDTH] = [8193, 16_384];

/** What filterRowLocal asks of its refusal, and answers, with the refusal answering `answer` for every shape. */
function asked(array: SparseGrid, include: SparseGrid, answer: CellValue | null = NUM_ERROR) {
  const shapes: TableShape[] = [];
  const refused = (shape: TableShape) => {
    shapes.push(shape);
    return answer === null ? null : NUM_ERROR;
  };
  return { answer: filterRowLocal(array, include, refused), shapes };
}

const ones = (count: number): CellValue[][] => Array.from({ length: count }, () => [1]);
const blankRow = (width: number): CellValue[] => Array.from({ length: width }, () => "");

describe("filterRowLocal's refusal of the kept table (#935)", () => {
  it("asks the refusal for the kept rows' shape before copying any, and answers its refusal", () => {
    const array = read(262_144, [], blankRow(FULL_WIDTH));
    const past = asked(array, read(262_144, ones(TALL), [false]));
    assert.deepEqual(past, { answer: NUM_ERROR, shapes: [{ rows: TALL, columns: FULL_WIDTH }] });
    assert.equal(refusesTable({ rows: TALL, columns: FULL_WIDTH }), true);
    assert.equal(refusesTable({ rows: TALL - 1, columns: FULL_WIDTH }), false);
    assert.deepEqual(asked(array, read(262_144, ones(TALL - 1), [false])).shapes, [{ rows: TALL - 1, columns: FULL_WIDTH }]);
  });
  it("copies only the kept rows, so one kept row of a tall include is one row", () => {
    const include = read(262_144, [[1], ...Array.from({ length: 100_000 }, () => [0])], [0]);
    const { answer, shapes } = asked(read(262_144, [], blankRow(FULL_WIDTH)), include, null);
    assert.deepEqual(shapes, [{ rows: 1, columns: FULL_WIDTH }]);
    assert.deepEqual(answer, [blankRow(FULL_WIDTH)]);
  });
  it("answers an include error or an empty selection without asking", () => {
    assert.deepEqual(asked(read(10, [[1], [2]], [""]), read(10, [[true], [DIV_ZERO_ERROR]], [false])), { answer: DIV_ZERO_ERROR, shapes: [] });
    assert.deepEqual(asked(read(10, [[1], [2]], [""]), read(10, [[false], [0]], [false])), { answer: null, shapes: [] });
  });
});

const CELLS: CellValue[] = [1, 0, -2, 0.5, "", "x", true, false, NA_ERROR, DIV_ZERO_ERROR];
const FLAGS: CellValue[] = [true, false, false, 0, 1, 2, "", "x", NA_ERROR];
const SEEDS = 3000;
const MAX_ROWS = 12;
const MAX_WIDTH = 3;
const TALLER_INCLUDE_SHARE = 0.1;
const MIN_ANSWERED_SHARE = 1 / 3;

const between = (random: Random, low: number, high: number): number => low + Math.floor(random() * (high - low + 1));

function generatedReads(random: Random): [SparseGrid, SparseGrid] {
  const rows = between(random, 1, MAX_ROWS);
  const width = between(random, 1, MAX_WIDTH);
  const kept = (count: number, columns: number, cells: CellValue[]) =>
    Array.from({ length: count }, () => Array.from({ length: columns }, () => pick(random, cells)));
  const array = read(rows, kept(between(random, 0, rows), width, CELLS), kept(1, width, CELLS)[0] ?? []);
  const includeRows = random() < TALLER_INCLUDE_SHARE ? rows + 1 : rows;
  return [array, read(includeRows, kept(between(random, 0, rows), 1, FLAGS), [pick(random, FLAGS)])];
}

describe("filterRowLocal over generated reads", () => {
  it(`answers, when it answers, as FILTER over the tables written out whole (seeds 0–${SEEDS - 1})`, () => {
    const answered = Array.from({ length: SEEDS }, (_, seed) => seed).filter((seed) => {
      const [array, include] = generatedReads(seededRandom(seed));
      const answer = filterRowLocal(array, include);
      if (answer !== undefined) assert.deepEqual(answer, filterTable(whole(array), whole(include)), `seed ${seed}`);
      return answer !== undefined;
    });
    assert.ok(answered.length > SEEDS * MIN_ANSWERED_SHARE, `answered ${answered.length}`);
  });
});
