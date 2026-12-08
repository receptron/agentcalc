// criteriaOrderIndex answers ordering criteria from sorted cells; parseCriteria (with blankReadings for a
// formula's empty text) tests each cell. Over generated cells and criteria the two must name the same rows,
// and the index's sum must be the row-order sum whenever it gives one.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { criteriaOrderIndex, addsExactly } from "../../src/engine/criteriaOrderIndex.ts";
import { orderingCriteria, parseCriteria } from "../../src/engine/criteriaMatching.ts";
import { blankReadings } from "../../src/engine/criteriaBlank.ts";
import { isRangeNumber } from "../../src/engine/numericCoercion.ts";
import { spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";
import { criteriaText, storedCell } from "./criteriaGenerator.ts";

const CELLS: (string | number)[] = [
  0,
  -0,
  1,
  2,
  2,
  3,
  -1,
  -7,
  0.5,
  2.5,
  1e-300,
  1e300,
  -1e300,
  2 ** 52,
  "",
  "a",
  "A",
  "b",
  "é",
  "e",
  "x",
  "3",
  "10",
  "あ",
  "ア",
  " ",
  "ab",
  "TRUE",
];
const VALUES: CellValue[] = [0, 1, 2, 5, -3, 100, "", "t", true, 2 ** 40];
const TARGETS = ["0", "-0", "1", "2", "2.5", "-1", "1e300", "-1e300", "a", "b", "é", "e", "x", "あ", "3", " ", "TRUE", "=", ">a", "1/2/2020", "5%"];
const OPERATORS = [">", ">=", "<", "<=", "<>", "!=", "=>", "<<", "==", "="];
const CASES = 3000;
const MAX_CELLS = 12;

/** The rows parseCriteria matches, a "" read as a formula's empty text, as a range of stored values holds it. */
function scannedRows(cells: readonly (string | number)[], criteria: string): number[] {
  const parsed = parseCriteria(criteria);
  const { emptyText } = blankReadings(criteria, parsed(""));
  return cells.flatMap((cell, row) => ((cell === "" ? emptyText : parsed(cell)) ? [row] : []));
}

const rowOrderSum = (rows: readonly number[], values: readonly CellValue[]): number =>
  rows
    .map((row) => values[row] ?? "")
    .filter(isRangeNumber)
    .reduce<number>((sum, value) => sum + Number(value), 0);

function generatedCase(random: Random): { cells: (string | number)[]; criteria: string; values: CellValue[] } {
  const size = Math.floor(random() * MAX_CELLS);
  const cells = Array.from({ length: size }, () => pick(random, CELLS));
  const values = Array.from({ length: size }, () => pick(random, random() < 0.5 ? VALUES : [...VALUES, 0.1, 0.25]));
  return { cells, criteria: `${pick(random, OPERATORS)}${pick(random, TARGETS)}`, values };
}

/** Cells and criteria from criteriaGenerator.ts: case, width and script variants, numeric texts, wildcards. */
function criteriaGeneratorCase(random: Random): { cells: (string | number)[]; criteria: string; values: CellValue[] } {
  const size = Math.floor(random() * MAX_CELLS);
  return {
    cells: Array.from({ length: size }, () => storedCell(random)),
    criteria: criteriaText(random),
    values: Array.from({ length: size }, () => pick(random, VALUES)),
  };
}

describe("criteriaOrderIndex over generated cells", () => {
  it("names the rows parseCriteria matches, counts them, and sums them as the rows' order does", () => {
    const random = seededRandom(1);
    Array.from({ length: CASES }).forEach((_, at) => {
      const { cells, criteria, values } = (at % 2 === 0 ? generatedCase : criteriaGeneratorCase)(random);
      const ordering = orderingCriteria(criteria);
      const match = ordering && criteriaOrderIndex(cells).matching(ordering);
      if (!match) return;
      const rows = scannedRows(cells, criteria);
      const note = `case ${at}: ${criteria} over ${JSON.stringify(cells)}`;
      assert.deepEqual(match.rows(), rows, note);
      assert.equal(match.count, rows.length, note);
      const sum = match.sumOf(values);
      if (addsExactly(values)) assert.notEqual(sum, null, note);
      if (sum !== null) assert.ok(Object.is(sum, rowOrderSum(rows, values)), note);
    });
  });
});

describe("orderingCriteria", () => {
  it("reads orderings against numbers and texts, <> against a number, and unknown operators as matching nothing", () => {
    assert.deepEqual(orderingCriteria(">5"), { against: "number", ordering: ">", target: 5 });
    assert.deepEqual(orderingCriteria("<= 5"), { against: "number", ordering: "<=", target: 5 });
    assert.deepEqual(orderingCriteria("<b"), { against: "text", ordering: "<", target: "b" });
    assert.deepEqual(orderingCriteria("<>5"), { against: "differentNumber", target: 5 });
    assert.deepEqual(orderingCriteria("=>5"), { against: "nothing" });
    assert.deepEqual(orderingCriteria(">TRUE"), { against: "nothing" });
  });

  it("leaves equalities, <> against text, plain values and the bare operators to the other readers", () => {
    ["=5", "==5", "5", "a", "<>a", "=", "<>", ""].forEach((criteria) => assert.equal(orderingCriteria(criteria), null, criteria));
  });
});

describe("criteriaOrderIndex declines", () => {
  it("an ordering of numbers when a cell or the target is not finite", () => {
    assert.equal(criteriaOrderIndex([1, Number.POSITIVE_INFINITY]).matching({ against: "number", ordering: ">", target: 0 }), undefined);
    assert.equal(criteriaOrderIndex([1, 2]).matching({ against: "number", ordering: ">", target: Number.POSITIVE_INFINITY }), undefined);
    assert.equal(criteriaOrderIndex([1, 2]).matching({ against: "differentNumber", target: Number.NaN }), undefined);
  });

  it("a sum over values of another size, with an error, a fraction, or sizes past the exact integers", () => {
    const match = criteriaOrderIndex([1, 2, 3]).matching({ against: "number", ordering: ">", target: 1 });
    assert.equal(match?.sumOf([1, 2]), null);
    assert.equal(match?.sumOf([1, spreadsheetError("#N/A"), 3]), null);
    assert.equal(match?.sumOf([1, 0.5, 3]), null);
    assert.equal(match?.sumOf([Number.MAX_SAFE_INTEGER, 1, 0]), null);
    assert.equal(match?.sumOf([1, 2, 3]), 5);
  });

  it("nothing over an empty range", () => {
    const match = criteriaOrderIndex([]).matching({ against: "text", ordering: ">=", target: "a" });
    assert.deepEqual([match?.count, match?.rows(), match?.sumOf([])], [0, [], 0]);
  });
});
