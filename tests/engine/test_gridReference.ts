// Which table arguments are read as cells, keeping their blanks (cellGrid), and which are evaluated as values.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import "../../src/engine/functions/index.ts";
import { isGridReference, isOneCellReference } from "../../src/engine/functions/table-args.ts";

describe("isGridReference", () => {
  it("is true for a reference alone, LOG10 included: column LOG is on the grid, so it is a cell", () => {
    ["A1", "A1:B3", "$A$1", "Sheet1!A1:A9", "'My Sheet'!B2", "A:A", "1:1", "LOG10"].forEach((arg) => assert.equal(isGridReference(arg), true, arg));
  });

  it("is false for a function's bare name, though it is spelled like an address, and for anything else", () => {
    ["DAYS360", "ATAN2", "(DAYS360)", "SUM", "A1+1", "{1,2}", '"A1"', "", "TRUE", "A1#"].forEach((arg) => assert.equal(isGridReference(arg), false, arg));
  });

  it("isOneCellReference: one cell, or a range from a cell to itself, on any sheet", () => {
    ["A1", "$B$2", "A1:A1", "$A$1:A1", "Sheet1!C3", "Sheet1!C3:C3", "'My Sheet'!B2:B2", "LOG10"].forEach((arg) =>
      assert.equal(isOneCellReference(arg), true, arg),
    );
    ["A1:A2", "A1:B1", "A:A", "1:1", "Sheet1!A1:B2", "DAYS360", "A1+1", "", "{1}"].forEach((arg) => assert.equal(isOneCellReference(arg), false, arg));
  });
});
