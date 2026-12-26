// Counting over a range read without its blank cells past the sheet: every place it keeps no cell at
// is blank, and is counted without being listed. Generated ranges are compared with counting over the
// same range listed cell by cell. Rerun the generated part with SPARSE_CELLS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  blankCount,
  cellAt,
  cellsPast,
  countMeetingAll,
  denseCells,
  placesMatchingWithValues,
  placesMeetingAll,
  type SparseCells,
  type SparseCondition,
} from "../../src/engine/sparseCells.ts";
import { VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["SPARSE_CELLS_SEED"] ?? Date.now() % 100000);
const GENERATED_CASES = 2000;
const MAX_SIZE = 12;
const KEPT_BLANK_SHARE = 0.3;
const WHOLE_SHEET_CELLS = 1_048_576 * 16_384;

const isBlank = (value: CellValue): boolean => value === "";
const isNumber = (value: CellValue): boolean => typeof value === "number";
const sparse = (size: number, kept: [number, CellValue][]): SparseCells => ({
  size,
  places: kept.map(([place]) => place),
  values: kept.map(([, value]) => value),
});
const condition = (cells: SparseCells, matches: (value: CellValue) => boolean): SparseCondition => ({ cells, matches, matchesEmptyText: false });

describe("blankCount", () => {
  it("counts the places holding no kept cell, and the kept cells that read as blank", () => {
    assert.equal(
      blankCount(
        sparse(10, [
          [0, 1],
          [3, ""],
          [9, "a"],
        ]),
      ),
      8,
    );
    assert.equal(blankCount(denseCells(["", 1, ""])), 2);
  });
  it("counts a whole sheet arithmetically", { timeout: 10_000 }, () => assert.equal(blankCount(sparse(WHOLE_SHEET_CELLS, [[5, 1]])), WHOLE_SHEET_CELLS - 1));
  it("is 0 for no places", () => assert.equal(blankCount(sparse(0, [])), 0));
});

const CELL_AT_SEEDS = 500;
const CELL_AT_MAX_SIZE = 40;
const CELL_AT_DENSE_SHARE = 0.3;
const CELL_AT_KEPT_SHARE = 0.4;
const CELL_AT_VALUES: CellValue[] = [1, 0, "", "x", true, VALUE_ERROR];

describe("cellAt", () => {
  it("reads a kept cell at its place and every other place as blank", () => {
    const at = cellAt(
      sparse(6, [
        [2, "x"],
        [4, 0],
      ]),
    );
    assert.deepEqual([0, 1, 2, 3, 4, 5, 99].map(at), ["", "", "x", "", 0, "", ""]);
  });

  it(`reads every place as a Map of the kept places would (seeds 0–${CELL_AT_SEEDS - 1})`, () =>
    Array.from({ length: CELL_AT_SEEDS }, (_, seed) => seed).forEach((seed) => {
      const random = seededRandom(seed);
      const size = Math.floor(random() * CELL_AT_MAX_SIZE);
      const keepsAll = random() < CELL_AT_DENSE_SHARE;
      const places = Array.from({ length: size }, (_, place) => place).filter(() => keepsAll || random() < CELL_AT_KEPT_SHARE);
      const cells: SparseCells = { size, places, values: places.map(() => pick(random, CELL_AT_VALUES)) };
      const byPlace = new Map(places.map((place, index) => [place, cells.values[index] ?? ""]));
      const asked = [-1, 0.5, size, size + 1, ...Array.from({ length: size }, (_, place) => place)];
      assert.deepEqual(
        asked.map(cellAt(cells)),
        asked.map((place) => byPlace.get(place) ?? ""),
        `seed ${seed}`,
      );
    }));
});

describe("cellsPast", () => {
  it(`reads every place, and its empty text, as the cells laid out without their first ones (seeds 0–${CELL_AT_SEEDS - 1})`, () =>
    Array.from({ length: CELL_AT_SEEDS }, (_, seed) => seed).forEach((seed) => {
      const random = seededRandom(seed);
      const size = Math.floor(random() * CELL_AT_MAX_SIZE);
      const places = Array.from({ length: size }, (_, place) => place).filter(() => random() < CELL_AT_KEPT_SHARE);
      const values = places.map(() => pick(random, CELL_AT_VALUES));
      const emptyText = new Set(places.filter((_, index) => values[index] === "" && random() < CELL_AT_KEPT_SHARE));
      const cells: SparseCells = { size, places, values, emptyText };
      const count = Math.floor(random() * (size + 2));
      const laidOut = Array.from({ length: size }, (_, place) => cellAt(cells)(place)).slice(count);
      const past = cellsPast(cells, count);
      assert.equal(past.size, laidOut.length, `seed ${seed}`);
      const shifted = [...emptyText].filter((place) => place >= count).map((place) => place - count);
      assert.deepEqual(
        [...(past.emptyText ?? [])].toSorted((a, b) => a - b),
        shifted.toSorted((a, b) => a - b),
        `seed ${seed}`,
      );
      assert.deepEqual(
        laidOut.map((_, place) => cellAt(past)(place)),
        laidOut,
        `seed ${seed}`,
      );
    }));
});

describe("countMeetingAll", () => {
  it("counts the blank places when every criteria matches a blank", () =>
    assert.equal(
      countMeetingAll([condition(sparse(WHOLE_SHEET_CELLS, [[0, 1]]), isBlank), condition(sparse(WHOLE_SHEET_CELLS, [[1, 2]]), isBlank)]),
      WHOLE_SHEET_CELLS - 2,
    ));
  it("counts only kept places when one criteria refuses a blank", () =>
    assert.equal(
      countMeetingAll([
        condition(
          sparse(100, [
            [0, 1],
            [7, 2],
          ]),
          isNumber,
        ),
        condition(sparse(100, [[7, ""]]), isBlank),
      ]),
      2,
    ));
  it("answers #VALUE! for ranges of different sizes", () =>
    assert.equal(countMeetingAll([condition(sparse(3, []), isBlank), condition(sparse(4, []), isBlank)]), VALUE_ERROR));
  it("is 0 with no conditions", () => assert.equal(countMeetingAll([]), 0));
});

describe("placesMeetingAll", () => {
  it("keeps the candidates every condition matches, ascending", () =>
    assert.deepEqual(
      placesMeetingAll(
        9,
        [1, 4, 8],
        [
          condition(
            sparse(9, [
              [4, "a"],
              [8, "b"],
            ]),
            (value) => value !== "b",
          ),
        ],
      ),
      [1, 4],
    ));
  it("answers #VALUE! for a condition of another size", () => assert.equal(placesMeetingAll(9, [1], [condition(sparse(8, []), isBlank)]), VALUE_ERROR));
  it("keeps nothing from no candidates", () => assert.deepEqual(placesMeetingAll(9, [], [condition(sparse(9, []), isBlank)]), []));
});

describe("placesMatchingWithValues", () => {
  it("tests the places either range keeps a cell at, a blank criteria cell included", () =>
    assert.deepEqual(
      placesMatchingWithValues(
        condition(
          sparse(10, [
            [2, "a"],
            [5, "b"],
          ]),
          (value) => value !== "b",
        ),
        sparse(10, [
          [0, 1],
          [5, 2],
          [9, 3],
        ]),
      ),
      [0, 2, 9],
    ));
  it("leaves out values past the criteria range", () =>
    assert.deepEqual(
      placesMatchingWithValues(
        condition(sparse(3, []), isBlank),
        sparse(10, [
          [1, 1],
          [6, 2],
        ]),
      ),
      [1],
    ));
});

// Generated: a range listed cell by cell, and the same range kept sparse — every non-blank cell and
// some blank ones kept, every other place blank.
const VALUES: CellValue[] = ["", "", "", 0, 1, 2, "a", "b", true, ""];
const MATCHERS: ((value: CellValue) => boolean)[] = [isBlank, isNumber, (value) => value === "a", (value) => value !== "", () => true, () => false];

const denseList = (random: Random, size: number): CellValue[] => Array.from({ length: size }, () => pick(random, VALUES));
const keptOf = (random: Random, values: CellValue[]): SparseCells => {
  const places = values.flatMap((value, place) => (value !== "" || random() < KEPT_BLANK_SHARE ? [place] : []));
  return { size: values.length, places, values: places.map((place) => values[place] ?? "") };
};
const rowsWhere = (size: number, test: (row: number) => boolean): number[] => Array.from({ length: size }, (_, row) => row).filter(test);

describe(`generated ranges against counting cell by cell (seed ${SEED})`, () => {
  const random = seededRandom(SEED);
  const cases = Array.from({ length: GENERATED_CASES }, () => {
    const size = Math.floor(random() * MAX_SIZE);
    const lists = Array.from({ length: 1 + Math.floor(random() * 3) }, () => denseList(random, size));
    return { size, lists, kept: lists.map((list) => keptOf(random, list)), matchers: lists.map(() => pick(random, MATCHERS)) };
  });

  it("counts blanks as the listed range does", () =>
    cases.forEach(({ lists, kept }) => lists.forEach((list, index) => assert.equal(blankCount(kept[index] ?? denseCells([])), list.filter(isBlank).length))));

  it("counts the places meeting every condition as the listed ranges do", () =>
    cases.forEach(({ size, lists, kept, matchers }) => {
      const conditions = kept.map((cells, index) => condition(cells, matchers[index] ?? isBlank));
      const expected = rowsWhere(size, (row) => lists.every((list, index) => (matchers[index] ?? isBlank)(list[row] ?? ""))).length;
      assert.equal(countMeetingAll(conditions), expected);
    }));

  it("finds every matched row holding a value", () =>
    cases.forEach(({ size, lists, kept, matchers }) => {
      const [values = [], ...criteriaLists] = lists;
      const [valueCells = denseCells([]), ...criteriaCells] = kept;
      const conditions = criteriaCells.map((cells, index) => condition(cells, matchers[index + 1] ?? isBlank));
      const matched = placesMeetingAll(size, valueCells.places, conditions);
      const expected = rowsWhere(size, (row) => criteriaLists.every((list, index) => (matchers[index + 1] ?? isBlank)(list[row] ?? "")));
      assert.ok(Array.isArray(matched));
      assert.deepEqual(
        matched.map(cellAt(valueCells)).filter((value) => !isBlank(value)),
        expected.map((row) => values[row] ?? "").filter((value) => !isBlank(value)),
      );
    }));

  it("pairs a criteria range with its values as the listed ranges do", () =>
    cases.forEach(({ size, lists, kept, matchers }) => {
      const [criteria = [], values = criteria] = lists;
      const [criteriaCells = denseCells([]), valueCells = criteriaCells] = kept;
      const matches = matchers[0] ?? isBlank;
      const rows = placesMatchingWithValues(condition(criteriaCells, matches), valueCells);
      const expected = rowsWhere(size, (row) => matches(criteria[row] ?? ""));
      assert.deepEqual(
        rows.map(cellAt(valueCells)).filter((value) => !isBlank(value)),
        expected.map((row) => values[row] ?? "").filter((value) => !isBlank(value)),
      );
      rows.forEach((row) => assert.ok(matches(criteria[row] ?? "")));
    }));
});
