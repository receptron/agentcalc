// The part of XLOOKUP's return range it answers at a matched position: a cell of a one-row or one-column range,
// the matched row or column of a range of several of both, nothing past the end.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { lookedUpBounds, lookupDirection } from "../../src/engine/lookedUpReference.ts";
import type { RangeBounds } from "../../src/engine/formulaRefs.ts";

const bounds = (startRow: number, endRow: number, startCol: number, endCol: number, sheetPrefix = ""): RangeBounds => ({
  sheetPrefix,
  startRow,
  endRow,
  startCol,
  endCol,
});

describe("lookupDirection", () => {
  it("is a row for a range along one row", () => assert.equal(lookupDirection(bounds(1, 1, 0, 4)), "row"));
  it("is a column for a range down one column", () => assert.equal(lookupDirection(bounds(1, 5, 3, 3)), "column"));
  it("counts one cell as a column", () => assert.equal(lookupDirection(bounds(2, 2, 2, 2)), "column"));
  it("counts a block as a column", () => assert.equal(lookupDirection(bounds(1, 3, 0, 2)), "column"));
});

describe("lookedUpBounds over a column", () => {
  const column = bounds(1, 3, 4, 4, "Sheet2!");
  it("answers the cell at each position", () => {
    [0, 1, 2].forEach((matchIdx) => assert.deepEqual(lookedUpBounds(column, "column", matchIdx), bounds(1 + matchIdx, 1 + matchIdx, 4, 4, "Sheet2!")));
  });
  it("answers nothing past the end", () => assert.equal(lookedUpBounds(column, "column", 3), null));
  it("answers nothing for a negative position", () => assert.equal(lookedUpBounds(column, "column", -1), null));
  it("reads the return range's own direction, not the lookup's", () => assert.deepEqual(lookedUpBounds(column, "row", 1), bounds(2, 2, 4, 4, "Sheet2!")));
});

describe("lookedUpBounds over a row", () => {
  const row = bounds(2, 2, 3, 7);
  it("answers the cell at each position", () => {
    [0, 2, 4].forEach((matchIdx) => assert.deepEqual(lookedUpBounds(row, "row", matchIdx), bounds(2, 2, 3 + matchIdx, 3 + matchIdx)));
  });
  it("answers nothing past the end", () => assert.equal(lookedUpBounds(row, "row", 5), null));
});

describe("lookedUpBounds over one cell", () => {
  const cell = bounds(4, 4, 1, 1);
  it("answers the cell at the first position", () => assert.deepEqual(lookedUpBounds(cell, "column", 0), cell));
  it("answers nothing at any other", () => assert.equal(lookedUpBounds(cell, "column", 1), null));
});

describe("lookedUpBounds over a block", () => {
  const block = bounds(1, 3, 4, 5);
  it("answers the matched row for a lookup down a column", () => assert.deepEqual(lookedUpBounds(block, "column", 1), bounds(2, 2, 4, 5)));
  it("answers the matched column for a lookup along a row", () => assert.deepEqual(lookedUpBounds(block, "row", 1), bounds(1, 3, 5, 5)));
  it("answers nothing past the last row", () => assert.equal(lookedUpBounds(block, "column", 3), null));
  it("answers nothing past the last column", () => assert.equal(lookedUpBounds(block, "row", 2), null));
  it("answers nothing for a negative position", () => {
    assert.equal(lookedUpBounds(block, "column", -1), null);
    assert.equal(lookedUpBounds(block, "row", -1), null);
  });
});
