// How far a formula's answer reached, and what the next calculation leaves out because of it.
// Generated cases print their seed; rerun one with TABLE_REACH_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { knownNotToReach, reachOfAnswer, sameReach } from "../../src/engine/tableReach.ts";
import { seededRandom } from "./seededRandom.ts";

const AREA = { top: 2, left: 2, bottom: 3, right: 3 };
const SHEET_ROWS = 1_048_576;
const GENERATED_CASES = 500;
const GENERATED_SPAN = 30;
const reachSeed = Number(process.env["TABLE_REACH_SEED"] ?? Date.now() % 1_000_000);

describe("reachOfAnswer", () => {
  it("is the formula's own cell for one value", () => {
    assert.deepEqual(reachOfAnswer({ row: 1, col: 4 }, []), { top: 1, left: 4, bottom: 1, right: 4 });
  });

  it("runs to the last row and column the table spilled into", () => {
    const spilled = [
      { row: 1, col: 2 },
      { row: 3, col: 1 },
      { row: 2, col: 2 },
    ];
    assert.deepEqual(reachOfAnswer({ row: 1, col: 1 }, spilled), { top: 1, left: 1, bottom: 3, right: 2 });
  });

  it("reads a spill down a whole column", () => {
    const spilled = Array.from({ length: SHEET_ROWS }, (_, row) => ({ row, col: 0 }));
    assert.deepEqual(reachOfAnswer({ row: 0, col: 0 }, spilled), { top: 0, left: 0, bottom: SHEET_ROWS - 1, right: 0 });
  });

  it(`holds every spilled cell and reaches no further (seed ${reachSeed})`, () => {
    const random = seededRandom(reachSeed);
    const coordinate = (): number => Math.floor(random() * GENERATED_SPAN);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const anchor = { row: coordinate(), col: coordinate() };
      // A table spills from its formula's cell down and to the right.
      const spilled = Array.from({ length: Math.floor(random() * GENERATED_SPAN) }, () => ({ row: anchor.row + coordinate(), col: anchor.col + coordinate() }));
      const area = reachOfAnswer(anchor, spilled);
      const context = `seed ${reachSeed}: ${JSON.stringify({ anchor, spilled })}`;
      assert.deepEqual([area.top, area.left], [anchor.row, anchor.col], context);
      assert.ok(
        spilled.every(({ row, col }) => area.top <= row && row <= area.bottom && area.left <= col && col <= area.right),
        context,
      );
      assert.ok(area.bottom === anchor.row || spilled.some(({ row }) => row === area.bottom), context);
      assert.ok(area.right === anchor.col || spilled.some(({ col }) => col === area.right), context);
    });
  });
});

describe("knownNotToReach", () => {
  const known = new Map([
    ["near", { top: 0, left: 0, bottom: 2, right: 2 }],
    ["far", { top: 0, left: 0, bottom: 1, right: 1 }],
  ]);

  it("is true only for a formula known to stop short of the area", () => {
    assert.equal(knownNotToReach(known, "far", AREA), true);
    assert.equal(knownNotToReach(known, "near", AREA), false);
  });

  it("is false for a formula never calculated", () => {
    assert.equal(knownNotToReach(known, "unknown", AREA), false);
    assert.equal(knownNotToReach(new Map(), "far", AREA), false);
  });

  it("counts a shared edge as reaching", () => {
    assert.equal(knownNotToReach(new Map([["edge", { top: 3, left: 3, bottom: 5, right: 5 }]]), "edge", AREA), false);
    assert.equal(knownNotToReach(new Map([["beside", { top: 0, left: 4, bottom: 9, right: 4 }]]), "beside", AREA), true);
  });
});

describe("sameReach", () => {
  it("holds for the same formulas reaching the same cells, in any order", () => {
    const a = new Map([
      ["x", AREA],
      ["y", { top: 0, left: 0, bottom: 0, right: 0 }],
    ]);
    assert.equal(sameReach(a, new Map([...a].toReversed())), true);
    assert.equal(sameReach(new Map(), new Map()), true);
  });

  it("fails for a formula more, or one reaching elsewhere", () => {
    assert.equal(sameReach(new Map([["x", AREA]]), new Map()), false);
    assert.equal(sameReach(new Map([["x", AREA]]), new Map([["x", { ...AREA, bottom: 4 }]])), false);
    assert.equal(sameReach(new Map([["x", AREA]]), new Map([["y", AREA]])), false);
  });
});
