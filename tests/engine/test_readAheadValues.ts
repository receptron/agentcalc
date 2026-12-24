import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { keepReadAhead, readAheadKey, takeReadAhead } from "../../src/engine/readAheadValues.ts";
import { spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";

describe("values read ahead for the cell being calculated", () => {
  const key = readAheadKey("index", ["(A1,A2)", " {1,2}", "1", "IF(RAND()<0.5,1,2) "], 3);

  it("are taken once each, earliest first", () => {
    const cell = { row: 0, col: 0 };
    keepReadAhead(cell, key, 1);
    keepReadAhead(cell, key, "x");
    assert.deepEqual(takeReadAhead(cell, key), { value: 1 });
    assert.deepEqual(takeReadAhead(cell, key), { value: "x" });
    assert.equal(takeReadAhead(cell, key), undefined);
  });

  it("keep an error, a logical and a blank as values", () => {
    const cell = { row: 1, col: 0 };
    [spreadsheetError("#REF!"), false, null].forEach((value) => keepReadAhead(cell, key, value));
    assert.deepEqual(takeReadAhead(cell, key), { value: spreadsheetError("#REF!") });
    assert.deepEqual(takeReadAhead(cell, key), { value: false });
    assert.deepEqual(takeReadAhead(cell, key), { value: null });
  });

  it("belong to one cell object, so another cell or a later calculation of the same cell takes none", () => {
    const cell = { row: 2, col: 0 };
    keepReadAhead(cell, key, 2);
    assert.equal(takeReadAhead({ row: 2, col: 0 }, key), undefined);
    assert.deepEqual(takeReadAhead(cell, key), { value: 2 });
  });

  it("keep nothing outside a cell", () => {
    keepReadAhead(undefined, key, 3);
    assert.equal(takeReadAhead(undefined, key), undefined);
  });

  it("are told apart by name, place and every argument, spaces around one aside", () => {
    const cell = { row: 3, col: 0 };
    keepReadAhead(cell, key, 4);
    assert.equal(takeReadAhead(cell, readAheadKey("MATCH", ["(A1,A2)", "{1,2}", "1", "IF(RAND()<0.5,1,2)"], 3)), undefined);
    assert.equal(takeReadAhead(cell, readAheadKey("INDEX", ["(A1,A2)", "{1,2}", "1", "IF(RAND()<0.5,1,2)"], 2)), undefined);
    assert.equal(takeReadAhead(cell, readAheadKey("INDEX", ["(A1,A3)", "{1,2}", "1", "IF(RAND()<0.5,1,2)"], 3)), undefined);
    assert.deepEqual(takeReadAhead(cell, readAheadKey("INDEX", ["(A1,A2)", "{1,2}", "1", "IF(RAND()<0.5,1,2)"], 3)), { value: 4 });
  });
});
