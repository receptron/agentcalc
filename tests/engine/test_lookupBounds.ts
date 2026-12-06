// VLOOKUP's col_index_num and HLOOKUP's row_index_num were used unchecked, so an
// index past the table addressed a cell OUTSIDE the range and returned whatever
// lived there — usually a silent 0 where Excel reports #REF! (#2360). INDEX
// already had this guard; these two did not.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { resolveTableOffset } from "../../src/engine/formulaRefs.ts";
import { SpreadsheetEngine, type SheetData } from "../../src/engine/index.ts";
import { cellAt } from "./cellAccess.ts";

// A1:B2 = [a, 1] / [b, 2]; the formula sits in C1.
const table = (formula: string): unknown => {
  const sheet: SheetData = {
    name: "S",
    data: [
      [{ v: "a" }, { v: 1 }, { v: formula }],
      [{ v: "b" }, { v: 2 }],
    ],
  };
  return cellAt(new SpreadsheetEngine().calculate(sheet).data, 0, 2);
};

describe("resolveTableOffset", () => {
  it("maps a 1-based position to a 0-based offset", () => {
    assert.equal(resolveTableOffset(1, 2), 0);
    assert.equal(resolveTableOffset(2, 2), 1);
  });

  it("rejects a position past the table", () => {
    assert.equal(resolveTableOffset(3, 2), null);
    assert.equal(resolveTableOffset(9, 2), null);
  });

  it("rejects zero and negative positions", () => {
    assert.equal(resolveTableOffset(0, 2), null);
    assert.equal(resolveTableOffset(-1, 2), null);
  });

  // INDEX reads a `0` position as "the whole line" and collapses it to the only
  // cell when the line is one long. A lookup index has no such meaning — its
  // columns are numbered from 1 — so `0` is out of range here too (Codex review).
  it("rejects zero even for a single-line table, unlike INDEX", () => {
    assert.equal(resolveTableOffset(0, 1), null);
  });

  it("rejects a non-finite position", () => {
    assert.equal(resolveTableOffset(NaN, 2), null);
  });

  it("truncates a fractional position toward zero, as Excel does", () => {
    assert.equal(resolveTableOffset(2.9, 2), 1);
  });
});

describe("VLOOKUP column bounds", () => {
  it("is #REF! when the column index is past the table", () => {
    assert.equal(table('=VLOOKUP("a",A1:B2,9,FALSE)'), "#REF!");
  });

  // Microsoft's VLOOKUP page: an index less than 1 is #VALUE!, past the table #REF! (#372).
  it("is #VALUE! for a zero or negative column index", () => {
    assert.equal(table('=VLOOKUP("a",A1:B2,0,FALSE)'), "#VALUE!");
    assert.equal(table('=VLOOKUP("a",A1:B2,-1,FALSE)'), "#VALUE!");
  });

  it("still returns the value for an in-range column", () => {
    assert.equal(table('=VLOOKUP("b",A1:B2,1,FALSE)'), "b", "column 1 is the key column");
    assert.equal(table('=VLOOKUP("b",A1:B2,2,FALSE)'), 2);
  });

  it("still reports #N/A when the key is not found", () => {
    assert.equal(table('=VLOOKUP("zz",A1:B2,2,FALSE)'), "#N/A", "a missing key is not a #REF!");
  });
});

// Excel searches before it reads the index: a missing key is #N/A whatever the index holds. Recorded
// for an index past a one-cell table (`VLOOKUP(2,A2,2,FALSE)` is #N/A) and an error index
// (`HLOOKUP(2,B1:D3,A1,FALSE)` with A1 #VALUE! is #N/A); an index outside a wider table follows.
describe("a missing key outranks the index", () => {
  it("is #N/A for VLOOKUP with a missing key and an index past the table", () => {
    assert.equal(table('=VLOOKUP("zz",A1:B2,9,FALSE)'), "#N/A");
  });

  it("is #N/A for VLOOKUP with a missing key and a zero or negative index", () => {
    assert.equal(table('=VLOOKUP("zz",A1:B2,0,FALSE)'), "#N/A");
    assert.equal(table('=VLOOKUP("zz",A1:B2,-1,FALSE)'), "#N/A");
  });

  it("is #N/A for HLOOKUP with a missing key and an index past the table", () => {
    assert.equal(table('=HLOOKUP("zz",A1:B2,9,FALSE)'), "#N/A");
  });

  // The approximate path reaches #N/A by a different route (no candidate <= the
  // key) rather than by an absent exact match, so it needs its own case.
  it("is #N/A on the approximate path when the key is below every candidate", () => {
    assert.equal(table("=VLOOKUP(0,A1:B2,9,TRUE)"), "#N/A");
  });
});

// A one-column table is where INDEX's whole-line `0` would have slipped through.
const oneColumn = (formula: string): unknown => {
  const sheet: SheetData = {
    name: "S",
    data: [[{ v: "a" }, { v: formula }], [{ v: "b" }]],
  };
  return cellAt(new SpreadsheetEngine().calculate(sheet).data, 0, 1);
};

describe("single-line tables still reject index 0", () => {
  it("is #VALUE! for VLOOKUP with index 0 on a single-column table", () => {
    assert.equal(oneColumn('=VLOOKUP("a",A1:A2,0,FALSE)'), "#VALUE!");
  });

  it("still returns the key column for index 1", () => {
    assert.equal(oneColumn('=VLOOKUP("b",A1:A2,1,FALSE)'), "b");
  });

  it("is #N/A when the key is missing too: the search comes first", () => {
    assert.equal(oneColumn('=VLOOKUP("zz",A1:A2,0,FALSE)'), "#N/A");
  });

  it("still reports #N/A for a missing key with a valid index", () => {
    assert.equal(oneColumn('=VLOOKUP("zz",A1:A2,1,FALSE)'), "#N/A");
  });
});

describe("HLOOKUP row bounds", () => {
  it("is #REF! when the row index is past the table", () => {
    assert.equal(table('=HLOOKUP("a",A1:B2,9,FALSE)'), "#REF!");
  });

  it("still returns the value for an in-range row", () => {
    assert.equal(table('=HLOOKUP("a",A1:B2,2,FALSE)'), "b");
  });
});
