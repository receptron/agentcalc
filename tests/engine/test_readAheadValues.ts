import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { keepReadAhead, readAheadKey, takeReadAhead, withReadAheadEvaluation, withReadAheadScope } from "../../src/engine/readAheadValues.ts";
import { spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import type { FormulaValue } from "../../src/engine/types.ts";

const CALL = "INDEX((A1,A2),{1,2},1,IF(RAND()<0.5,1,2))";
const key = readAheadKey("index", ["(A1,A2)", " {1,2}", "1", "IF(RAND()<0.5,1,2) "], 3);

describe("values read ahead for the cell being calculated", () => {
  it("are taken once each, earliest first", () => {
    const cell = { row: 0, col: 0 };
    withReadAheadScope(cell, undefined, () => {
      keepReadAhead(cell, key, 1, CALL);
      keepReadAhead(cell, key, "x", CALL);
      assert.deepEqual(takeReadAhead(cell, key), { value: 1 });
      assert.deepEqual(takeReadAhead(cell, key), { value: "x" });
      assert.equal(takeReadAhead(cell, key), undefined);
    });
  });

  it("keep an error, a logical and empty text as values", () => {
    const cell = { row: 1, col: 0 };
    withReadAheadScope(cell, undefined, () => {
      [spreadsheetError("#REF!"), false, ""].forEach((value) => keepReadAhead(cell, key, value, CALL));
      assert.deepEqual(takeReadAhead(cell, key), { value: spreadsheetError("#REF!") });
      assert.deepEqual(takeReadAhead(cell, key), { value: false });
      assert.deepEqual(takeReadAhead(cell, key), { value: "" });
    });
  });
});

describe("the scopes values read ahead are kept in", () => {
  it("are taken only in the scope that kept them, not in one inside it, and are gone once it ends", () => {
    const cell = { row: 2, col: 0 };
    withReadAheadScope(cell, undefined, () => {
      withReadAheadScope(cell, undefined, () => keepReadAhead(cell, key, 1, CALL));
      keepReadAhead(cell, key, 2, CALL);
      assert.equal(
        withReadAheadScope(cell, undefined, () => takeReadAhead(cell, key)),
        undefined,
      );
      assert.deepEqual(takeReadAhead(cell, key), { value: 2 });
      keepReadAhead(cell, key, 3, CALL);
    });
    assert.equal(
      withReadAheadScope(cell, undefined, () => takeReadAhead(cell, key)),
      undefined,
    );
  });

  it("belong to one cell object: another cell's scope inside neither keeps nor takes them", () => {
    const cell = { row: 3, col: 0 };
    const other = { row: 3, col: 0 };
    withReadAheadScope(cell, undefined, () => {
      keepReadAhead(cell, key, 3, CALL);
      withReadAheadScope(other, undefined, () => {
        keepReadAhead(cell, key, 4, CALL);
        assert.equal(takeReadAhead(other, key), undefined);
        assert.equal(takeReadAhead(cell, key), undefined);
      });
      assert.deepEqual(takeReadAhead(cell, key), { value: 3 });
      assert.equal(takeReadAhead(cell, key), undefined);
    });
  });

  it("keep nothing outside a cell or a scope", () => {
    const cell = { row: 4, col: 0 };
    keepReadAhead(cell, key, 5, CALL);
    withReadAheadScope(undefined, undefined, () => {
      keepReadAhead(undefined, key, 6, CALL);
      assert.equal(takeReadAhead(undefined, key), undefined);
    });
    assert.equal(
      withReadAheadScope(cell, undefined, () => takeReadAhead(cell, key)),
      undefined,
    );
  });

  it("are told apart by name, place and every argument, spaces around one aside", () => {
    const cell = { row: 5, col: 0 };
    withReadAheadScope(cell, undefined, () => {
      keepReadAhead(cell, key, 7, CALL);
      assert.equal(takeReadAhead(cell, readAheadKey("MATCH", ["(A1,A2)", "{1,2}", "1", "IF(RAND()<0.5,1,2)"], 3)), undefined);
      assert.equal(takeReadAhead(cell, readAheadKey("INDEX", ["(A1,A2)", "{1,2}", "1", "IF(RAND()<0.5,1,2)"], 2)), undefined);
      assert.equal(takeReadAhead(cell, readAheadKey("INDEX", ["(A1,A3)", "{1,2}", "1", "IF(RAND()<0.5,1,2)"], 3)), undefined);
      assert.deepEqual(takeReadAhead(cell, readAheadKey("INDEX", ["(A1,A2)", "{1,2}", "1", "IF(RAND()<0.5,1,2)"], 3)), { value: 7 });
    });
  });
});

describe("where values read ahead are kept", () => {
  it("are kept only where the scope's call writes the call reading ahead once", () => {
    const cell = { row: 5, col: 0 };
    const keptIn = (written: string, call: string): { value: FormulaValue } | undefined =>
      withReadAheadScope(cell, written, () => {
        keepReadAhead(cell, key, 1, call);
        return takeReadAhead(cell, key);
      });
    assert.deepEqual(keptIn(`${CALL}, 1`, CALL.replace(",1,", ", 1, ")), { value: 1 });
    assert.equal(keptIn(`${CALL},${CALL}`, CALL), undefined);
    assert.equal(keptIn(`SUM(1),ABS(${CALL})+${CALL}`, CALL), undefined);
    assert.equal(keptIn("A1:A4,2", CALL), undefined);
    assert.equal(keptIn(`${CALL},${CALL.toLowerCase()}`, CALL), undefined);
    assert.deepEqual(keptIn(CALL.toLowerCase(), CALL), { value: 1 });
    assert.deepEqual(keptIn(`${CALL},"${CALL}"`, CALL), { value: 1 });
  });

  it("are taken through the one evaluation the call asks for, not through two, and an evaluation keeps none", () => {
    const cell = { row: 6, col: 0 };
    withReadAheadScope(cell, undefined, () => {
      keepReadAhead(cell, key, 1, CALL);
      keepReadAhead(cell, key, 2, CALL);
      assert.equal(
        withReadAheadEvaluation(cell, () => withReadAheadEvaluation(cell, () => takeReadAhead(cell, key))),
        undefined,
      );
      assert.deepEqual(
        withReadAheadEvaluation(cell, () => takeReadAhead(cell, key)),
        { value: 1 },
      );
      withReadAheadEvaluation(cell, () => keepReadAhead(cell, key, 3, CALL));
      assert.deepEqual(takeReadAhead(cell, key), { value: 2 });
      assert.equal(takeReadAhead(cell, key), undefined);
    });
  });
});
