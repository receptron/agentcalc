// Whether a table can spill from its cell, told from its shape alone: compared, for generated small
// tables, with listing every cell it covers. Rerun the generated part with SPILL_REFUSAL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isHugeTable, NOT_BLANK, PAST_THE_EDGE, spillRefusal } from "../../src/engine/spillRefusal.ts";
import { MAX_TABLE_CELLS, MAX_TABLE_COLUMNS, MAX_TABLE_ROWS } from "../../src/engine/cellArray.ts";
import { spillTargets } from "../../src/engine/spillTargets.ts";
import type { CellCoordinates } from "../../src/engine/cellCoordinates.ts";
import { seededRandom } from "./seededRandom.ts";

const SEED = Number(process.env["SPILL_REFUSAL_SEED"] ?? Date.now() % 100000);
const GENERATED_CASES = 2000;
const MAX_SIDE = 6;
const MAX_TAKEN = 4;

const at = (row: number, col: number): CellCoordinates => ({ row, col });

describe("isHugeTable", () => {
  it("holds past the cells a function may build", () => {
    assert.equal(isHugeTable({ rows: MAX_TABLE_CELLS, columns: 1 }), false);
    assert.equal(isHugeTable({ rows: MAX_TABLE_CELLS + 1, columns: 1 }), true);
    assert.equal(isHugeTable({ rows: MAX_TABLE_ROWS - 1, columns: 3 }), true);
  });
  it("does not hold for an empty or one-cell table", () => {
    assert.equal(isHugeTable({ rows: 0, columns: 0 }), false);
    assert.equal(isHugeTable({ rows: 1, columns: 1 }), false);
  });
});

describe("spillRefusal", () => {
  it("refuses a table past the bottom or right edge, before any cell it covers", () => {
    assert.equal(spillRefusal(at(1, 0), { rows: MAX_TABLE_ROWS, columns: 1 }), PAST_THE_EDGE);
    assert.equal(spillRefusal(at(0, 2), { rows: 1, columns: MAX_TABLE_COLUMNS - 1 }, [at(0, 3)]), PAST_THE_EDGE);
    assert.equal(spillRefusal(at(MAX_TABLE_ROWS - 1, 0), { rows: 2, columns: 1 }), PAST_THE_EDGE);
  });
  it("lets a table reaching the last row and column spill", () =>
    assert.equal(spillRefusal(at(0, 1), { rows: MAX_TABLE_ROWS, columns: MAX_TABLE_COLUMNS - 1 }, []), null));
  it("refuses a table over a taken cell", () => assert.equal(spillRefusal(at(0, 1), { rows: MAX_TABLE_ROWS - 1, columns: 3 }, [at(1, 1)]), NOT_BLANK));
  it("ignores its own cell and cells beside the table", () =>
    assert.equal(spillRefusal(at(2, 2), { rows: 3, columns: 3 }, [at(2, 2), at(1, 2), at(2, 1), at(5, 2), at(2, 5)]), null));
  it("checks no cell when none are given", () => assert.equal(spillRefusal(at(0, 0), { rows: 2, columns: 2 }), null));
});

describe(`generated tables against listing their cells (seed ${SEED})`, () => {
  it("refuses exactly when a covered cell other than its own is taken", () => {
    const random = seededRandom(SEED);
    const side = (): number => 1 + Math.floor(random() * MAX_SIDE);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const anchor = at(Math.floor(random() * MAX_SIDE), Math.floor(random() * MAX_SIDE));
      const shape = { rows: side(), columns: side() };
      const taken = Array.from({ length: Math.floor(random() * MAX_TAKEN) }, () =>
        at(Math.floor(random() * 2 * MAX_SIDE), Math.floor(random() * 2 * MAX_SIDE)),
      );
      const table = Array.from({ length: shape.rows }, () => Array.from({ length: shape.columns }, () => 0));
      const listed = spillTargets(anchor, table).some(({ row, col }) => taken.some((cell) => cell.row === row && cell.col === col));
      assert.equal(spillRefusal(anchor, shape, taken), listed ? NOT_BLANK : null, JSON.stringify({ anchor, shape, taken }));
    });
  });
});
