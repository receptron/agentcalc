/** IMSUM and IMPRODUCT calculate an argument that is one value once: the read that tells a value from an array is the
 *  value they combine, so a volatile argument is not drawn twice. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import "../../src/engine/index.ts";
import { functionRegistry, type FunctionContext } from "../../src/engine/registry.ts";
import type { CellValue } from "../../src/engine/types.ts";

/** Computed arguments with the value each gives. */
const COMPUTED: readonly (readonly [string, CellValue])[] = [
  ["1+1", 2],
  ['CONCAT("1","+i")', "1+i"],
  ["NOT(TRUE)", false],
  ['""&""', ""],
];

/** How many times `name` evaluates `computed`, written after a literal complex number. */
function evaluationsOf(name: string, [computed, value]: readonly [string, CellValue]): number {
  const evaluated: string[] = [];
  const context: FunctionContext = {
    functionName: name,
    getCellValue: () => 1,
    getRangeValues: () => [1],
    evaluateFormula: (formula) => {
      evaluated.push(formula);
      return formula === computed ? value : "1+i";
    },
  };
  functionRegistry.get(name)?.handler(['"1+i"', computed], context);
  return evaluated.filter((formula) => formula === computed).length;
}

describe("IMSUM and IMPRODUCT calculate a one-value argument once", () => {
  ["IMSUM", "IMPRODUCT"].forEach((name) => {
    COMPUTED.forEach((computed) => {
      it(`${name}("1+i", ${computed[0]})`, () => {
        assert.equal(evaluationsOf(name, computed), 1);
      });
    });
  });
});
