/** The regression functions calculate an argument written as a calculation once: the fit's data, the new x laid out
 *  from it, the flags and the covariance choice read from it share one value within one call. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import "../../src/engine/index.ts";
import { functionRegistry, type FunctionContext } from "../../src/engine/registry.ts";
import type { CellValue, FormulaValue } from "../../src/engine/types.ts";

const withHeader = (label: string, grid: CellValue[][]): CellValue[][] => [[label], ...grid];
const X: CellValue[][] = [[1], [2], [3], [4], [5], [6]];
const OUTCOME: CellValue[][] = [[0], [1], [0], [1], [1], [1]];
const WEIGHTS: CellValue[][] = [[1], [2], [1], [2], [1], [2]];
const GROUPS: CellValue[][] = [["a"], ["a"], ["b"], ["b"], ["c"], ["c"]];

/** The cells each reference holds: x, an outcome of 0 and 1 that no x separates, weights, new x and group labels, and
 *  the same under a header row. */
const GRIDS: ReadonlyMap<string, CellValue[][]> = new Map<string, CellValue[][]>([
  ["A1:A6", X],
  ["B1:B6", OUTCOME],
  ["C1:C6", WEIGHTS],
  ["D1:D2", [[2.5], [7]]],
  ["E1:E6", GROUPS],
  ["H1:H7", withHeader("y", OUTCOME)],
  ["I1:I7", withHeader("x", X)],
  ["J1:J7", withHeader("w", WEIGHTS)],
  ["K1:K7", withHeader("g", GROUPS)],
]);

/** What a written value answers: a flag, a word, a number. */
const VALUES: ReadonlyMap<string, CellValue> = new Map<string, CellValue>([
  ["TRUE", true],
  ["FALSE", false],
  ['"HC0"', "HC0"],
  ["0.5", 0.5],
  ['"huber"', "huber"],
  ["1.345", 1.345],
  ["0.1", 0.1],
  ['"binomial"', "binomial"],
  ['"negativebinomial"', "negativebinomial"],
  ['"log"', "log"],
  ['"cluster"', "cluster"],
  ['"HAC:1"', "HAC:1"],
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
      return GRIDS.get(written(range)) ?? [[VALUES.get(written(range)) ?? 0]];
    },
    evaluateFormula: (formula) => {
      reads.push(formula);
      return VALUES.get(written(formula)) ?? GRIDS.get(written(formula))?.[0]?.[0] ?? 0;
    },
  };
  return { answer: functionRegistry.get(name)?.handler([...args], context), reads };
}

/** Calls whose arguments each read as data, a flag, a word or a number. */
const CALLS: readonly (readonly [string, readonly string[]])[] = [
  ["LINEST", ["B1:B6", "A1:A6", "TRUE", "TRUE"]],
  ["LOGEST", ["C1:C6", "A1:A6", "TRUE", "FALSE"]],
  ["TREND", ["B1:B6", "A1:A6", "D1:D2", "TRUE"]],
  ["TREND", ["B1:B6", "A1:A6"]],
  ["TREND", ["B1:B6"]],
  ["GROWTH", ["C1:C6", "A1:A6", "D1:D2", "TRUE"]],
  ["GROWTH", ["C1:C6"]],
  ["OLS", ["B1:B6", "A1:A6", "TRUE", "FALSE", '"HC0"']],
  ["OLS.RESID", ["B1:B6", "A1:A6", "TRUE"]],
  ["OLS.PREDICT", ["B1:B6", "A1:A6", "D1:D2", "0.1", "TRUE"]],
  ["OLS.PREDICT", ["B1:B6", "A1:A6"]],
  ["LOGIT", ["B1:B6", "A1:A6", "TRUE", "FALSE"]],
  ["LOGIT.PREDICT", ["B1:B6", "A1:A6", "D1:D2", "TRUE"]],
  ["LOGIT.PREDICT", ["B1:B6", "A1:A6"]],
  ["POISSON.REG", ["B1:B6", "A1:A6", "TRUE", "FALSE", "TRUE"]],
  ["WLS", ["B1:B6", "A1:A6", "C1:C6", "TRUE", "FALSE", "TRUE", '"HC0"']],
  ["QUANTREG.PREDICT", ["B1:B6", "A1:A6", "0.5", "D1:D2", "0.1"]],
  ["QUANTREG.PREDICT", ["B1:B6", "A1:A6", "0.5"]],
  ["GLM", ["B1:B6", "A1:A6", '"binomial"', "", "TRUE", "FALSE", "TRUE", "C1:C6"]],
  ["GLM", ["C1:C6", "A1:A6", '"negativebinomial"', '"log"', "TRUE", "FALSE", "TRUE", "0.5"]],
  ["OLS.INFLUENCE", ["B1:B6", "A1:A6", "TRUE"]],
  ["QUANTREG", ["C1:C6", "A1:A6", "0.5"]],
  ["RLM", ["C1:C6", "A1:A6"]],
  ["RLM", ["J1:J7", "I1:I7", '"huber"', "1.345", "TRUE"]],
  ["QUANTREG", ["J1:J7", "I1:I7", "0.5", "TRUE"]],
  ["WLS", ["B1:B6", "A1:A6", "C1:C6", "TRUE", "FALSE", "TRUE", '"HAC:1"', "TRUE"]],
  ["GROWTH", ["C1:C6", "A1:A6"]],
  ["QUANTREG.PREDICT", ["B1:B6", "", "0.5"]],
  ["OLS", ["B1:B6", "A1:A6", "TRUE", "FALSE", '"cluster"', "E1:E6"]],
  ["OLS", ["B1:B6", "A1:A6", "TRUE", "FALSE", '"HAC:1"', "TRUE"]],
  ["WLS", ["B1:B6", "A1:A6", "C1:C6", "TRUE", "FALSE", "TRUE", '"cluster"', "E1:E6"]],
  ["OLS", ["H1:H7", "I1:I7", "TRUE", "TRUE", '"cluster"', "K1:K7"]],
  ["WLS", ["H1:H7", "I1:I7", "J1:J7", "TRUE", "TRUE", "TRUE", '"HC0"']],
  ["GLM", ["H1:H7", "I1:I7", '"binomial"', "", "TRUE", "TRUE", "TRUE", "J1:J7"]],
  ["OLS.PREDICT", ["B1:B6"]],
  ["LOGIT.PREDICT", ["B1:B6"]],
];

/** Whether an answer is a fit's, not an error: a call that fails early would read each argument once without a fix. */
const isAnswer = (answer: FormulaValue | undefined): boolean =>
  Array.isArray(answer) ? answer.flat().some((cell) => typeof cell === "number") : typeof answer === "number";

describe("each call answers a fit, so a single read is not an early failure's", () => {
  CALLS.forEach(([name, args]) => {
    it(`${name}(${args.join(", ")})`, () => {
      assert.ok(isAnswer(callOf(name, args).answer));
    });
  });
});

describe("regression functions calculate an argument written as a calculation once", () => {
  CALLS.forEach(([name, args]) => {
    args.forEach((arg, at) => {
      if (arg === "") return;
      const withComputed = args.map((each, index) => (index === at ? computed(each) : each));
      it(`${name}(${withComputed.join(", ")})`, () => {
        const { answer, reads } = callOf(name, withComputed);
        assert.equal(reads.filter((read) => read === computed(arg)).length, 1);
        assert.deepEqual(answer, callOf(name, args).answer);
      });
    });
  });
});
