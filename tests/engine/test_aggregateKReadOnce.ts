/** AGGREGATE's array form uses the value telling k's kind calculated: the lift decision and k itself do not calculate k
 *  again, so a volatile k computed in one piece is drawn once. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import "../../src/engine/index.ts";
import { functionRegistry, type FunctionContext } from "../../src/engine/registry.ts";
import type { CellValue, FormulaValue } from "../../src/engine/types.ts";

const COLUMN = [1, 2, 3, 4];

/** The numbers of an array constant such as `{1,2}`, in order. */
const constantNumbers = (text: string): number[] => text.slice(1, -1).split(",").map(Number);

/** What a computed k, written `K()`, answers on each calculation, in turn: a volatile k. */
type Draws = readonly FormulaValue[];

/** What a range or an array constant holds. */
const valuesOf = (range: string): number[] => (range.startsWith("{") ? constantNumbers(range) : COLUMN);

/** One call of AGGREGATE over `args`: its answer and every calculation of k, in order, tagged with the reader. */
function callOf(args: string[], draws: Draws): { answer: unknown; kReads: string[] } {
  const kReads: string[] = [];
  const draw = (tag: string): FormulaValue => {
    kReads.push(`${tag}:K()`);
    return draws[kReads.length - 1] ?? 0;
  };
  const formulaReader = (formula: string): CellValue => {
    if (formula !== "K()") return Number(formula);
    const value = draw("formula");
    return Array.isArray(value) ? 0 : value;
  };
  const context: FunctionContext = {
    functionName: "AGGREGATE",
    getCellValue: () => 0,
    getRangeValues: valuesOf,
    getRangeValuesKeepingBlanks: valuesOf,
    getRangeGrid: () => COLUMN.map((value) => [value]),
    evaluateFormula: formulaReader,
    evaluateValue: (formula) => (formula === "K()" ? draw("value") : Number(formula)),
  };
  return { answer: functionRegistry.get("AGGREGATE")?.handler(args, context), kReads };
}

describe("AGGREGATE's array form calculates a computed k once", () => {
  it("LARGE with k computed: one read, the answer from it", () => {
    assert.deepEqual(callOf(["14", "4", "A1:A4", "K()"], [2, 1]), { answer: 3, kReads: ["value:K()"] });
  });

  it("SMALL with k computed: one read, the answer from it", () => {
    assert.deepEqual(callOf(["15", "6", "A1:A4", "K()"], [3, 1]), { answer: 3, kReads: ["value:K()"] });
  });

  it("LARGE lifted over a computed table of k: one read, one answer per k", () => {
    const draws: Draws = [[[1, 2]], [[3, 4]]];
    assert.deepEqual(callOf(["14", "4", "A1:A4", "K()"], draws), { answer: [[4, 3]], kReads: ["value:K()"] });
  });
});
