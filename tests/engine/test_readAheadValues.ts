import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { keepReadAhead, readAheadKey, takeReadAhead, withReadAheadScope } from "../../src/engine/readAheadValues.ts";
import { spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";

const key = readAheadKey("index", ["(A1,A2)", " {1,2}", "1", "IF(RAND()<0.5,1,2) "], 3);

describe("values read ahead for the cell being calculated", () => {
  it("are taken once each, earliest first", () => {
    const cell = { row: 0, col: 0 };
    withReadAheadScope(cell, () => {
      keepReadAhead(cell, key, 1);
      keepReadAhead(cell, key, "x");
      assert.deepEqual(takeReadAhead(cell, key), { value: 1 });
      assert.deepEqual(takeReadAhead(cell, key), { value: "x" });
      assert.equal(takeReadAhead(cell, key), undefined);
    });
  });

  it("keep an error, a logical and empty text as values", () => {
    const cell = { row: 1, col: 0 };
    withReadAheadScope(cell, () => {
      [spreadsheetError("#REF!"), false, ""].forEach((value) => keepReadAhead(cell, key, value));
      assert.deepEqual(takeReadAhead(cell, key), { value: spreadsheetError("#REF!") });
      assert.deepEqual(takeReadAhead(cell, key), { value: false });
      assert.deepEqual(takeReadAhead(cell, key), { value: "" });
    });
  });
});

describe("the scopes values read ahead are kept in", () => {
  it("are taken in a scope inside the one that kept them, and are gone once it ends", () => {
    const cell = { row: 2, col: 0 };
    withReadAheadScope(cell, () => {
      withReadAheadScope(cell, () => keepReadAhead(cell, key, 1));
      keepReadAhead(cell, key, 2);
      assert.deepEqual(
        withReadAheadScope(cell, () => takeReadAhead(cell, key)),
        { value: 2 },
      );
    });
    assert.equal(
      withReadAheadScope(cell, () => takeReadAhead(cell, key)),
      undefined,
    );
  });

  it("belong to one cell object: another cell's scope inside neither keeps nor takes them", () => {
    const cell = { row: 3, col: 0 };
    const other = { row: 3, col: 0 };
    withReadAheadScope(cell, () => {
      keepReadAhead(cell, key, 3);
      withReadAheadScope(other, () => {
        keepReadAhead(cell, key, 4);
        assert.equal(takeReadAhead(other, key), undefined);
        assert.equal(takeReadAhead(cell, key), undefined);
      });
      assert.deepEqual(takeReadAhead(cell, key), { value: 3 });
      assert.equal(takeReadAhead(cell, key), undefined);
    });
  });

  it("keep nothing outside a cell or a scope", () => {
    const cell = { row: 4, col: 0 };
    keepReadAhead(cell, key, 5);
    withReadAheadScope(undefined, () => {
      keepReadAhead(undefined, key, 6);
      assert.equal(takeReadAhead(undefined, key), undefined);
    });
    assert.equal(
      withReadAheadScope(cell, () => takeReadAhead(cell, key)),
      undefined,
    );
  });

  it("are told apart by name, place and every argument, spaces around one aside", () => {
    const cell = { row: 5, col: 0 };
    withReadAheadScope(cell, () => {
      keepReadAhead(cell, key, 7);
      assert.equal(takeReadAhead(cell, readAheadKey("MATCH", ["(A1,A2)", "{1,2}", "1", "IF(RAND()<0.5,1,2)"], 3)), undefined);
      assert.equal(takeReadAhead(cell, readAheadKey("INDEX", ["(A1,A2)", "{1,2}", "1", "IF(RAND()<0.5,1,2)"], 2)), undefined);
      assert.equal(takeReadAhead(cell, readAheadKey("INDEX", ["(A1,A3)", "{1,2}", "1", "IF(RAND()<0.5,1,2)"], 3)), undefined);
      assert.deepEqual(takeReadAhead(cell, readAheadKey("INDEX", ["(A1,A2)", "{1,2}", "1", "IF(RAND()<0.5,1,2)"], 3)), { value: 7 });
    });
  });
});
