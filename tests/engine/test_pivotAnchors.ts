import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readPivotTables } from "../../src/engine/pivotTables.ts";
import { anchorIsFree, withPivotAnchors } from "../../src/engine/pivotAnchors.ts";
import { pivotFormula } from "../../src/engine/pivotFormula.ts";
import type { SpreadsheetCell } from "../../src/engine/types.ts";

const pivotsAt = (...anchors: string[]) => readPivotTables(anchors.map((at) => ({ source: "A1:B3", at, rows: ["k"], values: ["v"] }))).pivots;

describe("withPivotAnchors", () => {
  it("places each pivot's formula at its empty anchor, rows added to reach it, the stored grid untouched", () => {
    const data: SpreadsheetCell[][] = [[{ v: "k" }, { v: "v" }]];
    const [pivot] = pivotsAt("D3");
    assert.ok(pivot);
    const placed = withPivotAnchors(data, [pivot], "S");
    assert.equal(placed.length, 3);
    assert.deepEqual(placed[2]?.[3], { v: pivotFormula(pivot, "S") });
    assert.equal(placed[2]?.[0], undefined);
    assert.deepEqual(data, [[{ v: "k" }, { v: "v" }]]);
  });

  it("places a pivot over a blank written cell, never over a value or a formula", () => {
    const [pivot] = pivotsAt("A1");
    assert.ok(pivot);
    [{ v: "" }, {}].forEach((cell) => assert.deepEqual(withPivotAnchors([[cell]], [pivot], "S")[0]?.[0], { v: pivotFormula(pivot, "S") }));
    [{ v: 0 }, { v: "x" }, { v: "  " }, { v: "=1" }, { v: false }].forEach((cell) => assert.deepEqual(withPivotAnchors([[cell]], [pivot], "S")[0]?.[0], cell));
  });

  it("keeps the first of two pivots on one anchor, and changes nothing without pivots", () => {
    const pivots = pivotsAt("B2", "B2");
    const placed = withPivotAnchors([], pivots, "S");
    assert.deepEqual(placed[1]?.[1], { v: pivotFormula(pivots[0]!, "S") });
    const data: SpreadsheetCell[][] = [[{ v: 1 }]];
    assert.equal(withPivotAnchors(data, undefined, "S"), data);
    assert.equal(withPivotAnchors(data, [], "S"), data);
  });

  it("tells whether an anchor is free", () => {
    const [pivot] = pivotsAt("B1");
    assert.ok(pivot);
    assert.equal(anchorIsFree([[{ v: 1 }]], pivot), true);
    assert.equal(anchorIsFree([[{ v: 1 }, { v: 2 }]], pivot), false);
  });
});
