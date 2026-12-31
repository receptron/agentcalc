// A chain of cells each reading the next nests one cell's calculation per cell on the stack, so every frame a cell's
// calculation adds shortens the longest chain a sheet answers.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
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
  "through AGGREGATE beside a bound value": 23,
  "through AGGREGATE beside a draw": 24,
  "through AGGREGATE beside a LET, drawing": 26,
  "through a call over a value fallback": 35,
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
  "through AGGREGATE beside a bound value": 200,
  "through AGGREGATE beside a draw": 200,
  "through AGGREGATE beside a LET, drawing": 200,
  "through a call over a value fallback": 120,
};
const SHORT_CHAIN = 10;
const LONG_CHAIN = 30;
const PROBE = "CHAINSTACKPROBE";
const CHAIN_CHILD = fileURLToPath(new URL("./cellChainChild.ts", import.meta.url));

/** The stack frames held where `calculate` reaches the probe. */
function framesAtProbe(calculate: () => void): number {
  const frames = { count: 0 };
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = Infinity;
  const countFrames = (): number => ((frames.count = (new Error().stack ?? "").split("\n").length), LAST_VALUE);
  functionRegistry.register({ name: PROBE, minArgs: 0, maxArgs: 0, internal: true, handler: countFrames });
  try {
    calculate();
    return frames.count;
  } finally {
    Error.stackTraceLimit = limit;
  }
}

/** The stack frames held where the last of `cells` chained cells is calculated. */
const framesAtEnd = (cells: number, reading: Reading): number => framesAtProbe(() => assert.equal(chainedValue(cells, reading, `=${PROBE}()`), LAST_VALUE));

const framesPerCell = (reading: Reading): number => (framesAtEnd(LONG_CHAIN, reading) - framesAtEnd(SHORT_CHAIN, reading)) / (LONG_CHAIN - SHORT_CHAIN);

// Calls rewritten as themselves before they read the next cell (`_`), beside a column of ones: the frames per cell each holds.
const REWRITTEN_CALL_FRAMES: Readonly<Record<string, number>> = {
  "=MATCH({1},{1},_)": 21,
  "=ABS(INDEX(B1:B2,_))": 38,
  "=ABS(TAKE(B1:B2,_))": 38,
  "=ABS(XLOOKUP(_,B1:B2,B1:B2))": 38,
};

/** The stack frames held where the last of `cells` cells, each `written` reading the next, is calculated. */
function rewrittenFramesAtEnd(cells: number, written: string): number {
  const data = Array.from({ length: cells + 1 }, (_, row) => [{ v: row === cells ? `=${PROBE}()` : written.replaceAll("_", `A${row + 2}`) }, { v: 1 }]);
  return framesAtProbe(() => new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]));
}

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

describe("a chain of cells through a call rewritten as itself", () => {
  Object.entries(REWRITTEN_CALL_FRAMES).forEach(([written, ceiling]) => {
    it(`holds no more frames per cell through ${written}`, () => {
      const held = (rewrittenFramesAtEnd(LONG_CHAIN, written) - rewrittenFramesAtEnd(SHORT_CHAIN, written)) / (LONG_CHAIN - SHORT_CHAIN);
      // A chain that stopped reading the next cell would hold no frame per cell, and pass the ceiling alone.
      assert.ok(held > 0 && held <= ceiling, `${held} frames per cell`);
    });
  });
});
