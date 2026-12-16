/** IMSUM and IMPRODUCT calculate an argument that is one value once: the read that tells a value from an array is the
 *  value they combine, so a volatile argument is not drawn twice. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import "../../src/engine/index.ts";
import { functionRegistry, type FunctionContext } from "../../src/engine/registry.ts";
import type { FormulaValue } from "../../src/engine/types.ts";

/** Computed arguments with the value each gives. */
const VALUES: ReadonlyMap<string, FormulaValue> = new Map<string, FormulaValue>([
  ["1+1", 2],
  ["2+1", 3],
  ['CONCAT("1","+i")', "1+i"],
  ["NOT(TRUE)", false],
  ['""&""', ""],
]);

/** One call of `name` over `args`: its answer and every read, in order, each tagged with the reader. */
function readsOf(name: string, args: string[], sheetReaders: boolean): { answer: unknown; reads: string[] } {
  const reads: string[] = [];
  const reader = (tag: string) => (formula: string) => {
    reads.push(`${tag}:${formula}`);
    return VALUES.get(formula) ?? "1+i";
  };
  const context: FunctionContext = {
    functionName: name,
    getCellValue: () => 1,
    getRangeValues: () => [1],
    evaluateFormula: reader("formula"),
    ...(sheetReaders ? { evaluateValue: reader("value") } : {}),
  };
  return { answer: functionRegistry.get(name)?.handler(args, context), reads };
}

describe("IMSUM and IMPRODUCT calculate a one-value argument once", () => {
  ["IMSUM", "IMPRODUCT"].forEach((name) => {
    [...VALUES.keys()].forEach((computed) => {
      it(`${name}("1+i", ${computed}) with one reader`, () => {
        assert.deepEqual(readsOf(name, ['"1+i"', computed], false).reads, ['formula:"1+i"', `formula:${computed}`]);
      });
    });
  });

  it("with a sheet's two readers, each argument is read once through evaluateValue", () => {
    assert.deepEqual(readsOf("IMSUM", ["1+1", "2+1"], true), { answer: "5", reads: ["value:1+1", "value:2+1"] });
    assert.deepEqual(readsOf("IMPRODUCT", ["1+1", "2+1"], true), { answer: "6", reads: ["value:1+1", "value:2+1"] });
  });
});
