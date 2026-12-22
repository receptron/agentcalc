// ECDF, LMOMENTS, BARNARD.TEST and BOSCHLOO.TEST: worked examples, the arguments and their refusals.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";

const column = (values: readonly StoredCellValue[]): StoredCellValue[][] => values.map((value) => [value]);
const ecdf = (values: readonly StoredCellValue[], rest = ""): CellValue[][] => spilledBeside(`=ECDF(A1:A${values.length}${rest})`, column(values));
const lmoments = (values: readonly StoredCellValue[], rest = ""): CellValue[][] => spilledBeside(`=LMOMENTS(A1:A${values.length}${rest})`, column(values));
const near = (actual: CellValue | undefined, expected: number, tolerance: number): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= tolerance;

describe("ECDF", () => {
  it("steps at each distinct value, with the DKW band about it", () => {
    const width = Math.sqrt(Math.log(2 / (1 - 0.95)) / 8);
    assert.deepEqual(ecdf([3, 1, 2, 2]), [
      ["x", "cdf", "lower", "upper"],
      [1, 0.25, 0, 0.25 + width],
      [2, 0.75, 0.75 - width, 1],
      [3, 1, 1 - width, 1],
    ]);
  });

  it("evaluates at given points in their order, skipping text in the sample", () => {
    const cells = spilledBeside("=ECDF(A1:A4,{2.5,0,9})", column([3, 1, "x", 2]));
    assert.deepEqual(
      cells.slice(1).map((row) => [row[0], row[1]]),
      [
        [2.5, 2 / 3],
        [0, 0],
        [9, 1],
      ],
    );
  });

  it("refuses a confidence outside (0, 1) and a sample with no number", () => {
    ["0", "1"].forEach((confidence) => assert.deepEqual(ecdf([1, 2], `,,${confidence}`), [["#NUM!"]], confidence));
    assert.deepEqual(ecdf(["a", "b"]), [["#DIV/0!"]]);
  });
});

describe("LMOMENTS", () => {
  it("answers l1, l2 and the ratios t3, t4", () => {
    const cells = lmoments([1, 2, 3, 4]);
    assert.deepEqual(
      cells.map((row) => row[0]),
      ["l1", "l2", "t3", "t4"],
    );
    assert.equal(cells[0]?.[1], 2.5);
    assert.ok(near(cells[1]?.[1], 5 / 6, 1e-15));
    assert.ok(near(cells[2]?.[1], 0, 1e-15));
  });

  it("answers the L-moments themselves when not standardized, and #DIV/0! past the sample's size", () => {
    assert.deepEqual(
      lmoments([1, 2, 3, 4], ",3,FALSE").map((row) => row[0]),
      ["l1", "l2", "l3"],
    );
    assert.deepEqual(lmoments([7], ",2"), [
      ["l1", 7],
      ["l2", "#DIV/0!"],
    ]);
  });

  it("refuses an order count outside 1 to 20", () => {
    ["0", "21", "2.5"].forEach((orders) => assert.deepEqual(lmoments([1, 2, 3], `,${orders}`), [["#NUM!"]], orders));
  });
});

describe("BARNARD.TEST and BOSCHLOO.TEST", () => {
  it("answer scipy's documented examples", () => {
    assert.ok(near(formulaValue('=BARNARD.TEST({7,12;8,3},"less")'), 0.03407, 1e-5));
    assert.ok(near(formulaValue('=INDEX(BARNARD.TEST({7,12;8,3},"less",TRUE),1,2)'), -1.894, 1e-3));
    assert.ok(near(formulaValue('=BOSCHLOO.TEST({74,31;43,32},"greater")'), 0.0355, 1e-4));
    assert.ok(near(formulaValue('=INDEX(BOSCHLOO.TEST({74,31;43,32},"greater",TRUE),1,2)'), 0.0483, 1e-4));
  });

  it("answer a column of zeros as scipy: Barnard's p 1, Boschloo's #DIV/0!", () => {
    assert.equal(formulaValue("=BARNARD.TEST({0,3;0,4})"), 1);
    assert.equal(formulaValue("=BOSCHLOO.TEST({0,3;0,4})"), "#DIV/0!");
  });

  it("refuse a table past the size limit, a table not 2×2 and an unknown alternative", () => {
    assert.equal(formulaValue("=BARNARD.TEST({1000,1000;1,1})"), "#NUM!");
    assert.equal(formulaValue("=BOSCHLOO.TEST({1,2,3;4,5,6})"), "#N/A");
    assert.equal(formulaValue('=BARNARD.TEST({1,2;3,4},"up")'), "#VALUE!");
  });
});
