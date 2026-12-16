/** VLOOKUP, HLOOKUP and MATCH calculate an argument written in place once: the check for a written error and the read
 *  that uses it share one value, so a volatile argument is not drawn twice. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import "../../src/engine/index.ts";
import { functionRegistry, type FunctionContext } from "../../src/engine/registry.ts";
import type { CellValue } from "../../src/engine/types.ts";

/** Argument lists with one computed argument, the value it gives, and where it sits. */
const CASES: readonly (readonly [string, readonly string[], string, CellValue])[] = [
  ["VLOOKUP", ["1", "A1:C4", "1+1"], "1+1", 2],
  ["VLOOKUP", ["1", "A1:C4", "2", "NOT(TRUE)"], "NOT(TRUE)", false],
  ["VLOOKUP", ["1", "A1:C4", "2", "NOT(FALSE)"], "NOT(FALSE)", true],
  ["VLOOKUP", ["1", 'CONCAT("a","b")', "1"], 'CONCAT("a","b")', "ab"],
  ["HLOOKUP", ["1", "A1:C4", "1+1"], "1+1", 2],
  ["HLOOKUP", ["1", "A1:C4", "2", "NOT(TRUE)"], "NOT(TRUE)", false],
  ["HLOOKUP", ["1", 'CONCAT("a","b")', "1"], 'CONCAT("a","b")', "ab"],
  ["MATCH", ["1", "A1:A4", "0+0"], "0+0", 0],
  ["MATCH", ["1", 'CONCAT("a","b")'], 'CONCAT("a","b")', "ab"],
];

/** How many times `name` evaluates `computed` among `args`, over a table of 1, 2, 3, 5. */
function evaluationsOf(name: string, args: readonly string[], computed: string, value: CellValue): number {
  const evaluated: string[] = [];
  const context: FunctionContext = {
    functionName: name,
    getCellValue: () => 1,
    getRangeValues: () => [1, 2, 3, 5],
    getRangeGrid: () => [
      [1, 2, 3],
      [2, 3, 4],
      [3, 4, 5],
      [5, 6, 7],
    ],
    evaluateFormula: (formula) => {
      evaluated.push(formula);
      return formula === computed ? value : 1;
    },
  };
  functionRegistry.get(name)?.handler([...args], context);
  return evaluated.filter((formula) => formula === computed).length;
}

describe("lookups calculate an argument written in place once", () => {
  CASES.forEach(([name, args, computed, value]) => {
    it(`${name}(${args.join(", ")})`, () => {
      assert.equal(evaluationsOf(name, args, computed, value), 1);
    });
  });
});
