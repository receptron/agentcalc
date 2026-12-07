// valueArgument: ROW's and COLUMN's answer for a value (each element #VALUE!, an error element its own error)
// and the area ROWS and COLUMNS count for one (one cell for a scalar, the error a scalar error is).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { valueArea, valuePositions } from "../../src/engine/valueArgument.ts";
import { BLANK_ELEMENT } from "../../src/engine/blankElement.ts";
import { DIV_ZERO_ERROR, NA_ERROR, NAME_ERROR, NUM_ERROR, REF_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";

const oneCell = { sheetPrefix: "", startRow: 0, endRow: 0, startCol: 0, endCol: 0 };

describe("valuePositions", () => {
  it("answers #VALUE! for each value that is not an error, in the value's shape", () => {
    assert.deepEqual(valuePositions([[1, "a", true]]), [[VALUE_ERROR, VALUE_ERROR, VALUE_ERROR]]);
    assert.deepEqual(valuePositions([[0], [""], [false]]), [[VALUE_ERROR], [VALUE_ERROR], [VALUE_ERROR]]);
  });
  it("keeps each error element as the error it is", () => {
    assert.deepEqual(
      valuePositions([
        [DIV_ZERO_ERROR, 2],
        [NUM_ERROR, REF_ERROR],
      ]),
      [
        [DIV_ZERO_ERROR, VALUE_ERROR],
        [NUM_ERROR, REF_ERROR],
      ],
    );
    assert.deepEqual(valuePositions([[NAME_ERROR, NA_ERROR]]), [[NAME_ERROR, NA_ERROR]]);
  });
  it("answers a scalar as one element", () => {
    assert.equal(valuePositions(42), VALUE_ERROR);
    assert.equal(valuePositions(""), VALUE_ERROR);
    assert.equal(valuePositions(NA_ERROR), NA_ERROR);
  });
  it("reads a blank element as a value, and an empty table as empty", () => {
    assert.deepEqual(valuePositions([[BLANK_ELEMENT]]), [[VALUE_ERROR]]);
    assert.deepEqual(valuePositions([]), []);
    assert.deepEqual(valuePositions([[]]), [[]]);
  });
});

describe("valueArea", () => {
  it("is one cell for a scalar that is not an error", () => {
    [42, 0, "", "a", true, false].forEach((value) => assert.deepEqual(valueArea(value), oneCell, String(value)));
  });
  it("is the error a scalar error is", () => {
    assert.equal(valueArea(NA_ERROR), NA_ERROR);
    assert.equal(valueArea(DIV_ZERO_ERROR), DIV_ZERO_ERROR);
  });
  it("is a table's rows and columns, errors in it counted as cells", () => {
    assert.deepEqual(valueArea([[1, NA_ERROR, 3]]), { ...oneCell, endCol: 2 });
    assert.deepEqual(valueArea([[1], [2]]), { ...oneCell, endRow: 1 });
    assert.deepEqual(valueArea([[NA_ERROR]]), oneCell);
  });
  it("is no rows for an empty table", () => {
    assert.deepEqual(valueArea([]), { ...oneCell, endRow: -1, endCol: -1 });
  });
});
