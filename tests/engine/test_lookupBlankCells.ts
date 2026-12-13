// lookupBlankCells.ts: a blank array element where a lookup or a criteria reads a call's table is the blank
// cell it stands for; every other value is read as it is.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calledCriteriaCells, lookupCellOf, lookupRowsOf } from "../../src/engine/lookupBlankCells.ts";
import { BLANK_ELEMENT } from "../../src/engine/blankElement.ts";
import { NA_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";

const OTHERS: CellValue[] = [0, "", " ", "0", false, true, -1, NA_ERROR, "a"];

describe("lookupCellOf", () => {
  it("reads a blank element as a blank cell", () => assert.equal(lookupCellOf(BLANK_ELEMENT), null));
  OTHERS.forEach((value) => {
    it(`keeps ${JSON.stringify(value)}`, () => assert.equal(lookupCellOf(value), value));
  });
});

describe("lookupRowsOf", () => {
  it("reads each blank element of a table as a blank cell, keeping its shape", () => {
    assert.deepEqual(
      lookupRowsOf([
        [1, BLANK_ELEMENT],
        ["", BLANK_ELEMENT],
      ]),
      [
        [1, null],
        ["", null],
      ],
    );
  });
  it("keeps an empty table empty", () => assert.deepEqual(lookupRowsOf([]), []));
});

describe("calledCriteriaCells", () => {
  it('reads a blank element as a blank cell (""), and a "" as empty text', () => {
    const cells = calledCriteriaCells([BLANK_ELEMENT, "", 0, "a", BLANK_ELEMENT, ""]);
    assert.deepEqual(cells.values, ["", "", 0, "a", "", ""]);
    assert.deepEqual([...cells.emptyText], [1, 5]);
  });
  it("reads no cells as none", () => assert.deepEqual(calledCriteriaCells([]), { values: [], emptyText: new Set() }));
  it("keeps every other value, none of them empty text", () => {
    const others = OTHERS.filter((value) => value !== "");
    assert.deepEqual(calledCriteriaCells(others), { values: others, emptyText: new Set() });
  });
});
