// ROW and COLUMN of a range answer every row or column it spans, as Excel does (#378); they answered
// the first only. A call naming one row or column stays one value, so expressions over it read as
// before. The generated check: ROW(range) is the row of each cell, and agrees with SEQUENCE.
// Rerun with ROW_RANGE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { positionsOf, spansSeveral } from "../../src/engine/functions/reference-math.ts";
import { parseRangeBounds } from "../../src/engine/formulaRefs.ts";
import { spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const ROWS = [[1], [3], [5]];

describe("positionsOf and spansSeveral", () => {
  it("give one number for one row or column, a vector for several", () => {
    const bounds = parseRangeBounds("B4:D6");
    assert.ok(bounds);
    assert.deepEqual(positionsOf(bounds, "row"), [[4], [5], [6]]);
    assert.deepEqual(positionsOf(bounds, "column"), [[2, 3, 4]]);
    const one = parseRangeBounds("C10:C10");
    assert.ok(one);
    assert.equal(positionsOf(one, "row"), 10);
  });

  it("tell a call that answers a table from one that answers a value", () => {
    assert.equal(spansSeveral("ROW(A1:A3)", "row"), true);
    assert.equal(spansSeveral("ROW(A1:C1)", "row"), false);
    assert.equal(spansSeveral("COLUMN(A1:C1)", "column"), true);
    assert.equal(spansSeveral("ROW()", "row"), false);
    assert.equal(spansSeveral('ROW("x")', "row"), false);
  });
});

describe("in formulas", () => {
  it("spill and feed the functions around them", () => {
    assert.deepEqual(spilledBeside("=ROW(A2:A3)", ROWS), [[2], [3]]);
    assert.deepEqual(spilledBeside("=COLUMN(A1:C1)*2", ROWS), [[2, 4, 6]]);
    assert.equal(valueBelow(ROWS, "=SUMPRODUCT(ROW(A1:A3))"), 6);
    assert.equal(valueBelow(ROWS, "=SMALL(IF(A1:A3>1,ROW(A1:A3)),1)"), 2);
    assert.equal(valueBelow(ROWS, "=ROWS(ROW(A1:A3))"), 3);
    assert.deepEqual(spilledBeside("=ROW((A2:A3))", ROWS), [[2], [3]]);
    assert.equal(valueBelow(ROWS, "=ROW((C10))"), 10);
  });

  it("keep one value for one row or column", () => {
    assert.equal(valueBelow(ROWS, "=ROW(C10)"), 10);
    assert.equal(valueBelow(ROWS, "=ROW(A1:C1)+1"), 2);
    assert.equal(valueBelow(ROWS, '=MATCH(ROW(A2)&"x",A1:A3,0)'), "#N/A");
  });
});

const baseSeed = Number(process.env["ROW_RANGE_SEED"] ?? Date.now() % 1_000_000);

describe(`generated ranges (seed ${baseSeed})`, () => {
  it("ROW(range) is SEQUENCE over its rows, COLUMN over its columns", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 50 }).forEach(() => {
      const top = 1 + Math.floor(random() * 5);
      const height = 2 + Math.floor(random() * 3);
      const left = Math.floor(random() * 3);
      const width = 2 + Math.floor(random() * 3);
      const range = `${String.fromCharCode(65 + left)}${top}:${String.fromCharCode(65 + left + width - 1)}${top + height - 1}`;
      assert.deepEqual(spilledBeside(`=ROW(${range})`, ROWS), spilledBeside(`=SEQUENCE(${height},1,${top})`, ROWS), `seed ${baseSeed}: ${range}`);
      assert.deepEqual(spilledBeside(`=COLUMN(${range})`, ROWS), spilledBeside(`=SEQUENCE(1,${width},${left + 1})`, ROWS), `seed ${baseSeed}: ${range}`);
    });
  });
});
