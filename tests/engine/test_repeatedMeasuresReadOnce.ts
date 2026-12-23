/** ANOVA.RM and MANOVA read each data argument once: the check for an error cell and the reading of the lines share
 *  one grid. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import "../../src/engine/index.ts";
import { functionRegistry, type FunctionContext } from "../../src/engine/registry.ts";
import type { CellValue } from "../../src/engine/types.ts";

const SUBJECTS = ["s1", "s1", "s2", "s2", "s3", "s3", "s4", "s4"];
const LEVELS = ["a1", "a2", "a1", "a2", "a1", "a2", "a1", "a2"];
const VALUES = [3.1, 4.7, 2.2, 5.9, 3.8, 4.1, 2.9, 6.3];
const SECOND = [1.4, 0.2, 2.8, 1.1, 0.9, 2.5, 1.7, 0.6];
const GROUPS = ["g1", "g2", "g3", "g1", "g2", "g3", "g1", "g2"];

/** The cells each reference holds. */
const GRIDS: ReadonlyMap<string, CellValue[][]> = new Map<string, CellValue[][]>([
  ["A1:A8", VALUES.map((value) => [value])],
  ["B1:B8", SUBJECTS.map((subject) => [subject])],
  ["C1:C8", LEVELS.map((level) => [level])],
  ["D1:E8", VALUES.map((value, row) => [value, SECOND[row] ?? 0])],
  ["F1:F8", GROUPS.map((group) => [group])],
]);

/** How far a redraw moves the first observation: far enough to change every statistic, not by rounding. */
const REDRAW_SHIFT = 5;

/** The same references after a redraw: the first number of each moved, as a volatile argument's might be. */
const REDRAWN: ReadonlyMap<string, CellValue[][]> = new Map(
  [...GRIDS].map(([range, grid]) => [
    range,
    grid.map((row, at) => row.map((cell, column) => (at === 0 && column === 0 && typeof cell === "number" ? cell + REDRAW_SHIFT : cell))),
  ]),
);

/** One call of `name` over `args`, each reference giving `first`'s cells on its first read and `later`'s after. */
function callOf(name: string, args: string[], first: ReadonlyMap<string, CellValue[][]>, later = first) {
  const reads: string[] = [];
  const context: FunctionContext = {
    functionName: name,
    getCellValue: () => 0,
    getRangeValues: () => [],
    getRangeGrid: (range) => {
      const grids = reads.includes(range) ? later : first;
      reads.push(range);
      return grids.get(range) ?? [];
    },
    getSparseRangeValues: (range) => {
      reads.push(`stored ${range}`);
      return null;
    },
    evaluateFormula: (formula) => (formula === "FALSE" ? false : 0),
  };
  return { answer: functionRegistry.get(name)?.handler(args, context), reads };
}

/** A call of each function over the references above. */
const CALLS: readonly (readonly [string, string[]])[] = [
  ["ANOVA.RM", ["A1:A8", "B1:B8", "C1:C8"]],
  ["MANOVA", ["D1:E8", "F1:F8", "FALSE"]],
];

/** One call over stable references: whether it answered a table, and every reference read, in order. */
function readsOf(name: string, args: string[]): { table: boolean; reads: string[] } {
  const { answer, reads } = callOf(name, args, GRIDS);
  return { table: Array.isArray(answer) && answer.length > 1, reads };
}

describe("ANOVA.RM and MANOVA read each data argument once", () => {
  it("ANOVA.RM(values, subjects, within)", () => {
    assert.deepEqual(readsOf("ANOVA.RM", ["A1:A8", "B1:B8", "C1:C8"]), { table: true, reads: ["A1:A8", "B1:B8", "C1:C8"] });
  });

  it("MANOVA(responses, groups, FALSE)", () => {
    assert.deepEqual(readsOf("MANOVA", ["D1:E8", "F1:F8", "FALSE"]), { table: true, reads: ["D1:E8", "F1:F8"] });
  });

  CALLS.forEach(([name, args]) => {
    it(`${name} answers from the draw it checked when an argument changes between reads`, () => {
      const answer = callOf(name, args, GRIDS, REDRAWN).answer;
      assert.deepEqual(answer, callOf(name, args, GRIDS).answer);
      assert.notDeepEqual(answer, callOf(name, args, REDRAWN).answer);
    });
  });
});
