// A chain of cells each reading the next nests one cell's calculation per cell on the stack, so every frame a cell's
// calculation adds shortens the longest chain a sheet answers.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { functionRegistry } from "../../src/engine/registry.ts";
import { chainedValue, LAST_VALUE, READINGS, type Reading } from "./cellChains.ts";

// The frames one chained cell holds in each reading; one more per cell shortens the longest chain.
const CELL_FRAMES: Readonly<Record<string, number>> = {
  plainly: 12,
  "through OFFSET": 13,
  "through INDIRECT": 13,
  "through SUM": 21,
  "through LET": 22,
  "through nested calls": 60,
  "through nested LETs": 40,
  "through a union a choice answers": 24,
  "through AGGREGATE": 25,
  "through AGGREGATE's array form": 20,
  "through AGGREGATE leaving out errors": 19,
  "through AGGREGATE leaving out an error beside it": 20,
  "through AGGREGATE beside a bound value": 23,
  "through AGGREGATE beside a draw": 24,
  "through AGGREGATE beside a LET, drawing": 26,
  // A cell formula lifts over a one-cell array as its LET form does, its element evaluated where the call was met.
  "through ROUND beside a one-cell array": 21,
  "through IF beside a one-cell array": 18,
  "through SEQUENCE beside a one-cell array": 29,
  // A lift over one cell evaluates its element where the call was met, not under the frames of a lift over a table.
  "through ROUND lifted over a one-cell range": 21,
  "through ROUND lifted over a one-cell array LET binds": 30,
  "through IF lifted over a one-cell array LET binds": 27,
  "through SEQUENCE lifted over a one-cell array LET binds": 38,
};
// A chain each reading answers in a process of its own, just short of the longest 1.4.1 answers in it; a frame more per
// cell is the frame limits' to catch.
const CHAIN_CELLS: Readonly<Record<string, number>> = {
  plainly: 350,
  "through OFFSET": 350,
  "through INDIRECT": 350,
  "through SUM": 225,
  "through LET": 210,
  "through nested calls": 75,
  "through nested LETs": 115,
  "through a union a choice answers": 200,
  "through AGGREGATE": 200,
  "through AGGREGATE's array form": 240,
  "through AGGREGATE leaving out errors": 250,
  "through AGGREGATE leaving out an error beside it": 240,
  "through AGGREGATE beside a bound value": 200,
  "through AGGREGATE beside a draw": 200,
  "through AGGREGATE beside a LET, drawing": 200,
  // Just short of the longest each answers lifting over its one-cell array.
  "through ROUND beside a one-cell array": 240,
  "through IF beside a one-cell array": 240,
  "through SEQUENCE beside a one-cell array": 180,
  // Past the longest each answered under a lift over a table's frames.
  "through ROUND lifted over a one-cell range": 225,
  "through ROUND lifted over a one-cell array LET binds": 175,
  "through IF lifted over a one-cell array LET binds": 180,
  "through SEQUENCE lifted over a one-cell array LET binds": 140,
};
const SHORT_CHAIN = 10;
const LONG_CHAIN = 30;
const PROBE = "CHAINSTACKPROBE";
const CHAIN_CHILD = fileURLToPath(new URL("./cellChainChild.ts", import.meta.url));

/** The stack frames held where the last of `cells` chained cells is calculated. */
function framesAtEnd(cells: number, reading: Reading): number {
  const frames = { count: 0 };
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = Infinity;
  const countFrames = (): number => ((frames.count = (new Error().stack ?? "").split("\n").length), LAST_VALUE);
  functionRegistry.register({ name: PROBE, minArgs: 0, maxArgs: 0, internal: true, handler: countFrames });
  try {
    assert.equal(chainedValue(cells, reading, `=${PROBE}()`), LAST_VALUE);
    return frames.count;
  } finally {
    Error.stackTraceLimit = limit;
  }
}

const framesPerCell = (reading: Reading): number => (framesAtEnd(LONG_CHAIN, reading) - framesAtEnd(SHORT_CHAIN, reading)) / (LONG_CHAIN - SHORT_CHAIN);

describe("a chain of cells each reading the next", () => {
  Object.entries(READINGS).forEach(([name, reading]) => {
    it(`holds no more frames per cell ${name}`, () => {
      const held = framesPerCell(reading);
      assert.ok(held <= (CELL_FRAMES[name] ?? 0), `${held} frames per cell`);
    });

    it(`reaches the last cell's value ${name} after another sheet, in a process of its own`, () => {
      const child = spawnSync(process.execPath, ["--import", "tsx", CHAIN_CHILD, name, String(CHAIN_CELLS[name])], { encoding: "utf8" });
      assert.equal(child.stdout, "true", child.stderr.slice(0, 500));
    });
  });
});
