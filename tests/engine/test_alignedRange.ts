// SUMIF's sum_range and AVERAGEIF's average_range are read from their top-left cell over the
// criteria range's rows and columns, as Microsoft's SUMIF and AVERAGEIF pages describe.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { alignedValueRange } from "../../src/engine/alignedRange.ts";
import { valueBelow } from "./formulaAnswers.ts";

describe("alignedValueRange", () => {
  it("resizes from the top-left cell to the criteria range's size", () => {
    assert.equal(alignedValueRange("B1", "A1:A3"), "B1:B3");
    assert.equal(alignedValueRange("B1:B2", "A1:A3"), "B1:B3");
    assert.equal(alignedValueRange("B1:B9", "A1:A3"), "B1:B3");
    assert.equal(alignedValueRange("C1", "A1:B2"), "C1:D2");
    assert.equal(alignedValueRange("$B$2", "A1:A3"), "B2:B4");
    assert.equal(alignedValueRange("Data!B1", "A1:A3"), "Data!B1:B3");
    assert.equal(alignedValueRange("'My Sheet'!B1", "A1:A2"), "'My Sheet'!B1:B2");
  });

  it("starts a whole column or row at its first cell", () => {
    assert.equal(alignedValueRange("B:B", "A1:A3"), "B1:B3");
    assert.equal(alignedValueRange("2:2", "A1:A3"), "A2:A4");
    assert.equal(alignedValueRange("Data!$C:$C", "A1:B2"), "Data!C1:D2");
  });

  it("leaves what is no plain reference as written", () => {
    assert.equal(alignedValueRange("B:B", "A:A"), "B:B");
    assert.equal(alignedValueRange("B1:B3", "A:A"), "B1:B3");
    assert.equal(alignedValueRange("Prices", "A1:A3"), "Prices");
  });
});

describe("SUMIF and AVERAGEIF with a value range of another size", () => {
  const rows = [
    [1, 10],
    [2, 20],
    [3, 30],
  ];

  it("read the value range over the criteria range's size", () => {
    assert.equal(valueBelow(rows, '=SUMIF(A1:A3,">1",B1)'), 50);
    assert.equal(valueBelow(rows, '=SUMIF(A1:A3,">1",B1:B2)'), 50);
    assert.equal(valueBelow(rows, '=SUMIF(A1:A3,">1",B2:B3)'), 30);
    assert.equal(valueBelow(rows, '=AVERAGEIF(A1:A3,">1",B1)'), 25);
    assert.equal(valueBelow(rows, '=AVERAGEIF(A1:A3,">1",B1:B2)'), 25);
  });

  it("answer as before when the sizes match or no value range is given", () => {
    assert.equal(valueBelow(rows, '=SUMIF(A1:A3,">1",B1:B3)'), 50);
    assert.equal(valueBelow(rows, '=SUMIF(A1:A3,">1")'), 5);
    assert.equal(valueBelow(rows, '=AVERAGEIF(A1:A3,">1",B1:B3)'), 25);
  });

  it("keep SUMIFS strict: ranges of different sizes are #VALUE!", () => {
    assert.equal(valueBelow(rows, '=SUMIFS(B1:B2,A1:A3,">1")'), "#VALUE!");
  });

  it("work over two dimensions", () => {
    const grid = [
      [1, 2, 10, 20],
      [3, 4, 30, 40],
    ];
    assert.equal(valueBelow(grid, '=SUMIF(A1:B2,">1",C1)'), 90);
  });
});
