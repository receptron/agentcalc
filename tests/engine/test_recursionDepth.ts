// A formula chain recurses once per cell, so every stack frame a cell adds shortens the longest chain the engine can
// calculate. These pin the frames one level of each chain shape adds; a refactor that adds a frame fails here.
// To see which frames a level adds, print the probe's stack and compare it with the default branch's.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { functionRegistry } from "../../src/engine/index.ts";
import { calculateWorkbook } from "../../src/engine/calculator.ts";

let probedDepth = 0;
functionRegistry.register({
  name: "TEST.STACKPROBE",
  minArgs: 0,
  maxArgs: 0,
  handler: () => {
    probedDepth = (new Error().stack ?? "").split("\n").length;
    return 1;
  },
});

const SHALLOW_LEVELS = 3;

/** Frames per level, each the most the shape may take: where a level read through it stood when this was written. */
const FRAMES_PER_LEVEL: Record<string, { formula: (next: number) => string; most: number }> = {
  addition: { formula: (next) => `=A${next}+1`, most: 12 },
  "sole SUM": { formula: (next) => `=SUM(A${next}:A${next})`, most: 22 },
  "whole-row spill": { formula: (next) => `=SEQUENCE(1,1,SUM(${next}:${next})+1)`, most: 13 },
  brackets: { formula: (next) => `=(A${next})+1`, most: 12 },
  "call in an expression": { formula: (next) => `=ABS(A${next})+1`, most: 23 },
  "nested IF": { formula: (next) => `=IF(TRUE,A${next}+1,0)`, most: 19 },
  "spill reference": { formula: (next) => `=SUM(A${next}#)+1`, most: 15 },
  INDIRECT: { formula: (next) => `=INDIRECT("A${next}")+1`, most: 17 },
  OFFSET: { formula: (next) => `=OFFSET(A${next},0,0)+1`, most: 17 },
  LET: { formula: (next) => `=LET(x,A${next},x+1)`, most: 26 },
  SUMPRODUCT: { formula: (next) => `=SUMPRODUCT(A${next}:A${next})+1`, most: 27 },
};

function depthAt(formula: (next: number) => string, levels: number): number {
  const data = Array.from({ length: levels + 1 }, (_, row) => [{ v: row === levels ? "=TEST.STACKPROBE()" : formula(row + 2) }]);
  const traceLimit = Error.stackTraceLimit;
  // The default keeps ten frames, too few to see a chain.
  Error.stackTraceLimit = Infinity;
  probedDepth = 0;
  try {
    calculateWorkbook([{ name: "S", data }]);
  } finally {
    Error.stackTraceLimit = traceLimit;
  }
  return probedDepth;
}

describe("the stack a formula chain takes per cell", () => {
  Object.entries(FRAMES_PER_LEVEL).forEach(([shape, { formula, most }]) => {
    it(`${shape}: at most ${most} frames a level`, () => {
      const shallow = depthAt(formula, SHALLOW_LEVELS);
      assert.ok(shallow > 0, "the probe at the end of the chain was reached");
      assert.ok(depthAt(formula, SHALLOW_LEVELS + 1) - shallow <= most);
    });
  });
});

describe("a step's answer is its own property", () => {
  it("an `answer` on Object.prototype does not replace a formula's result", () => {
    Object.defineProperty(Object.prototype, "answer", { value: 77, enumerable: false, configurable: true });
    try {
      const [sheet] = calculateWorkbook([{ name: "S", data: [[{ v: "=1+2" }, { v: "=SUM(1,2)" }]] }]);
      assert.deepEqual(sheet.data[0], [3, 3]);
    } finally {
      Reflect.deleteProperty(Object.prototype, "answer");
    }
  });
});
