/** The t-tests, WILCOXON.TEST and MAD calculate an argument written as a calculation once: the check that tells a word
 *  from a number, or options from a second sample, and the reader after it share one value within one call. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import "../../src/engine/index.ts";
import { functionRegistry, type FunctionContext } from "../../src/engine/registry.ts";
import type { CellValue, FormulaValue } from "../../src/engine/types.ts";

/** The cells each reference holds: two samples, and two more the mock serves alike. */
const GRIDS: ReadonlyMap<string, CellValue[][]> = new Map<string, CellValue[][]>([
  ["A1:A6", [[1], [2], [3], [4], [5], [6]]],
  ["B1:B6", [[0], [1], [0], [1], [1], [1]]],
  ["C1:C6", [[1], [2], [1], [2], [1], [2]]],
  ["D1:D2", [[2.5], [7]]],
]);

/** What a written value answers: a flag, a word, a number. */
const VALUES: ReadonlyMap<string, CellValue> = new Map<string, CellValue>([
  ["TRUE", true],
  ["1", 1],
  ["2", 2],
  ["3", 3],
  ["1.5", 1.5],
  ['"less"', "less"],
  ['"greater"', "greater"],
  ['"normal"', "normal"],
]);

/** An argument written as a calculation that answers what `arg` does. */
const computed = (arg: string): string => `ID(${arg})`;
const written = (formula: string): string => (formula.startsWith("ID(") ? formula.slice("ID(".length, -1) : formula);

/** One call of `name`, and how many times each argument was calculated or read as a table. */
function callOf(name: string, args: readonly string[]): { answer: FormulaValue | undefined; reads: string[] } {
  const reads: string[] = [];
  const context: FunctionContext = {
    functionName: name,
    getCellValue: () => 0,
    getRangeValues: (range) => {
      reads.push(range);
      return (GRIDS.get(written(range)) ?? []).flat();
    },
    getRangeGrid: (range) => {
      reads.push(range);
      const grid = GRIDS.get(written(range));
      if (grid === undefined) throw Object.assign(new Error("not a table"), { errorType: "value" });
      return grid;
    },
    evaluateFormula: (formula) => {
      reads.push(formula);
      return VALUES.get(written(formula)) ?? GRIDS.get(written(formula))?.[0]?.[0] ?? 0;
    },
  };
  return { answer: functionRegistry.get(name)?.handler([...args], context), reads };
}

/** Calls whose arguments each read as data, a number or a word. */
const CALLS: readonly (readonly [string, readonly string[]])[] = [
  ["T.TEST", ["A1:A6", "C1:C6", "2", "1", "TRUE"]],
  ["T.TEST", ["A1:A6", "C1:C6", '"less"', "3"]],
  ["TTEST", ["A1:A6", "C1:C6", "1", "2", "TRUE"]],
  ["TTEST.1SAMP", ["A1:A6", "3", "2", "TRUE"]],
  ["TTEST.1SAMP", ["A1:A6", "3", '"greater"']],
  ["WILCOXON.TEST", ["A1:A6", '"less"']],
  ["WILCOXON.TEST", ["A1:A6", '"less"', "TRUE"]],
  ["WILCOXON.TEST", ["A1:A6", "C1:C6", '"greater"', "TRUE"]],
  ["MAD", ["A1:A6", '"normal"']],
  ["MAD", ["A1:A6", "1.5"]],
];

/** Whether an answer is a test's, not an error: a call that fails early would read each argument once without a fix. */
const isAnswer = (answer: FormulaValue | undefined): boolean =>
  Array.isArray(answer) ? answer.flat().some((cell) => typeof cell === "number") : typeof answer === "number";

describe("each call answers a test, so a single read is not an early failure's", () => {
  CALLS.forEach(([name, args]) => {
    it(`${name}(${args.join(", ")})`, () => {
      assert.ok(isAnswer(callOf(name, args).answer));
    });
  });
});

describe("the tests and MAD calculate an argument written as a calculation once", () => {
  CALLS.forEach(([name, args]) => {
    args.forEach((arg, at) => {
      // A sample is read as a table; only the arguments read as one value are written as a calculation here.
      if (arg === "" || GRIDS.has(arg)) return;
      const withComputed = args.map((each, index) => (index === at ? computed(each) : each));
      it(`${name}(${withComputed.join(", ")})`, () => {
        const { answer, reads } = callOf(name, withComputed);
        assert.equal(reads.filter((read) => read === computed(arg)).length, 1);
        assert.deepEqual(answer, callOf(name, args).answer);
      });
    });
  });
});
