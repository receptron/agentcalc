import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { keepReadAhead, readAheadKey, takeReadAhead, withReadAheadArgument } from "../../src/engine/readAheadValues.ts";
import { spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";

const CALL = "INDEX((A1,A2),{1,2},1,IF(RAND()<0.5,1,2))";
const key = readAheadKey("index", ["(A1,A2)", " {1,2}", "1", "IF(RAND()<0.5,1,2) "], 3);

describe("values read ahead for a reader's argument", () => {
  it("are taken once each, earliest first", () => {
    const cell = { row: 0, col: 0 };
    withReadAheadArgument(cell, CALL, () => {
      keepReadAhead(cell, key, 1, CALL);
      keepReadAhead(cell, key, "x", CALL);
      assert.deepEqual(takeReadAhead(cell, key), { value: 1 });
      assert.deepEqual(takeReadAhead(cell, key), { value: "x" });
      assert.equal(takeReadAhead(cell, key), undefined);
    });
  });

  it("keep an error, a logical and empty text as values", () => {
    const cell = { row: 1, col: 0 };
    withReadAheadArgument(cell, CALL, () => {
      [spreadsheetError("#REF!"), false, ""].forEach((value) => keepReadAhead(cell, key, value, CALL));
      assert.deepEqual(takeReadAhead(cell, key), { value: spreadsheetError("#REF!") });
      assert.deepEqual(takeReadAhead(cell, key), { value: false });
      assert.deepEqual(takeReadAhead(cell, key), { value: "" });
    });
  });

  it("are kept only where the argument is the call itself, case and spaces aside", () => {
    const cell = { row: 2, col: 0 };
    const keptFor = (argument: string): { value: unknown } | undefined =>
      withReadAheadArgument(cell, argument, () => {
        keepReadAhead(cell, key, 1, CALL);
        return takeReadAhead(cell, key);
      });
    assert.deepEqual(keptFor(` ${CALL.toLowerCase().replace(",1,", ", 1, ")} `), { value: 1 });
    assert.equal(keptFor(`IF(TRUE,${CALL})`), undefined);
    assert.equal(keptFor(`(${CALL})`), undefined);
    assert.equal(keptFor(`${CALL}+0`), undefined);
  });
});

describe("the scope of a reader's argument", () => {
  it("is the only one taken from: a scope inside it takes nothing, and its values are gone once it ends", () => {
    const cell = { row: 3, col: 0 };
    withReadAheadArgument(cell, CALL, () => {
      keepReadAhead(cell, key, 1, CALL);
      assert.equal(
        withReadAheadArgument(cell, CALL, () => takeReadAhead(cell, key)),
        undefined,
      );
      assert.deepEqual(takeReadAhead(cell, key), { value: 1 });
      keepReadAhead(cell, key, 2, CALL);
    });
    assert.equal(
      withReadAheadArgument(cell, CALL, () => takeReadAhead(cell, key)),
      undefined,
    );
    assert.equal(takeReadAhead(cell, key), undefined);
  });

  it("belongs to one cell object: another cell's scope inside neither keeps nor takes, and nothing is kept outside a cell or scope", () => {
    const cell = { row: 4, col: 0 };
    const other = { row: 4, col: 0 };
    keepReadAhead(cell, key, 5, CALL);
    withReadAheadArgument(cell, CALL, () => {
      keepReadAhead(cell, key, 3, CALL);
      withReadAheadArgument(other, CALL, () => {
        keepReadAhead(cell, key, 4, CALL);
        assert.equal(takeReadAhead(other, key), undefined);
        assert.equal(takeReadAhead(cell, key), undefined);
      });
      keepReadAhead(undefined, key, 6, CALL);
      assert.equal(takeReadAhead(undefined, key), undefined);
      assert.deepEqual(takeReadAhead(cell, key), { value: 3 });
      assert.equal(takeReadAhead(cell, key), undefined);
    });
  });

  it("tells keys apart by name, place and every argument, spaces around one aside", () => {
    const cell = { row: 5, col: 0 };
    withReadAheadArgument(cell, CALL, () => {
      keepReadAhead(cell, key, 7, CALL);
      assert.equal(takeReadAhead(cell, readAheadKey("MATCH", ["(A1,A2)", "{1,2}", "1", "IF(RAND()<0.5,1,2)"], 3)), undefined);
      assert.equal(takeReadAhead(cell, readAheadKey("INDEX", ["(A1,A2)", "{1,2}", "1", "IF(RAND()<0.5,1,2)"], 2)), undefined);
      assert.equal(takeReadAhead(cell, readAheadKey("INDEX", ["(A1,A2)", "{1,2}", "1", "IF(RAND()<0.5,2,1)"], 3)), undefined);
      assert.deepEqual(takeReadAhead(cell, readAheadKey("INDEX", ["(A1,A2)", "{1,2}", "1", "IF(RAND()<0.5,1,2)"], 3)), { value: 7 });
    });
  });
});
