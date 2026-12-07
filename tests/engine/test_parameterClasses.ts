// Whether a built-in keeps a reference given as an argument a reference, from Excel 365's parameter classes.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { keepsReference } from "../../src/engine/parameterClasses.ts";

describe("keepsReference", () => {
  it("keeps one at an R, S or X argument, in any case", () => {
    assert.equal(keepsReference("COUNTIF", 0, false), true);
    assert.equal(keepsReference("sum", 0, false), true);
    assert.equal(keepsReference("INDEX", 0, false), true);
    assert.equal(keepsReference("IF", 1, false), true);
    assert.equal(keepsReference("CHOOSE", 5, false), true);
  });

  it("reads it as a value or array at a V, F or I argument, and for a built-in not listed", () => {
    assert.equal(keepsReference("COUNTIF", 1, false), false);
    assert.equal(keepsReference("SUMPRODUCT", 0, false), false);
    assert.equal(keepsReference("TYPE", 0, true), false);
    assert.equal(keepsReference("IF", 0, false), false);
    assert.equal(keepsReference("ABS", 0, false), false);
    assert.equal(keepsReference("NO.SUCH", 0, false), false);
    assert.equal(keepsReference("", 0, false), false);
  });

  it("repeats the last letter past the list, or the last two after a 2", () => {
    assert.equal(keepsReference("LARGE", 1, false), false);
    assert.equal(keepsReference("SUM", 254, false), true);
    // SUMIFS:RRV2 — the summed range, then range and criteria pairs.
    assert.deepEqual(
      [0, 1, 2, 3, 4, 5, 6].map((index) => keepsReference("SUMIFS", index, false)),
      [true, true, false, true, false, true, false],
    );
    // SWITCH:FFX — the value, the first case, then every argument after.
    assert.deepEqual(
      [0, 1, 2, 3, 4].map((index) => keepsReference("SWITCH", index, false)),
      [false, false, true, true, true],
    );
  });

  it("keeps a one-cell reference at a Y argument, not an area", () => {
    assert.equal(keepsReference("SINGLE", 0, true), true);
    assert.equal(keepsReference("SINGLE", 0, false), false);
  });
});
