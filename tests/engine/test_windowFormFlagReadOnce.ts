/** ROLLING's window, ROMAN's form and FIRWIN's pass_zero, written as a calculation, are calculated once within one
 *  call: the check that tells a duration from a count, a flag from a number, or a word from a flag, and the reader
 *  after it share one value. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import "../../src/engine/index.ts";
import { functionRegistry, type FunctionContext } from "../../src/engine/registry.ts";
import type { CellValue, FormulaValue } from "../../src/engine/types.ts";

/** The cells each reference holds: values, and dates two days or so apart. */
const GRIDS: ReadonlyMap<string, CellValue[][]> = new Map<string, CellValue[][]>([
  ["A1:A6", [[1], [2], [3], [4], [5], [6]]],
  ["B1:B6", [[45000], [45001], [45002], [45004], [45005], [45008]]],
]);

/** What a written value answers. */
const VALUES: ReadonlyMap<string, CellValue> = new Map<string, CellValue>([
  ["TRUE", true],
  ["FALSE", false],
  ["2", 2],
  ["3", 3],
  ["5", 5],
  ["1999", 1999],
  ["0.3", 0.3],
  ['"7D"', "7D"],
  ['"hamming"', "hamming"],
  ['"highpass"', "highpass"],
  ['"left"', "left"],
]);

/** An argument written as a calculation that answers what `arg` does. */
const computed = (arg: string): string => `ID(${arg})`;
const written = (formula: string): string => (formula.startsWith("ID(") ? formula.slice("ID(".length, -1) : formula);

/** A reference's cells, a written value as a one-cell table, or a failure for anything else. */
function gridOf(range: string): CellValue[][] {
  const grid = GRIDS.get(written(range));
  const value = VALUES.get(written(range));
  if (grid !== undefined) return grid;
  if (value !== undefined) return [[value]];
  throw Object.assign(new Error("not a table"), { errorType: "value" });
}

/** One call of `name`, and every argument it calculated or read as a table, in order. */
function callOf(name: string, args: readonly string[]): { answer: FormulaValue | undefined; reads: string[] } {
  const reads: string[] = [];
  const context: FunctionContext = {
    functionName: name,
    getCellValue: () => 0,
    getRangeValues: (range) => {
      reads.push(range);
      return gridOf(range).flat();
    },
    getRangeGrid: (range) => {
      reads.push(range);
      return gridOf(range);
    },
    evaluateFormula: (formula) => {
      reads.push(formula);
      return VALUES.get(written(formula)) ?? GRIDS.get(written(formula))?.[0]?.[0] ?? 0;
    },
  };
  return { answer: functionRegistry.get(name)?.handler([...args], context), reads };
}

/** Calls, and the place of the argument written as a calculation in each. */
const CALLS: readonly (readonly [string, readonly string[], number])[] = [
  ["ROLLING", ["A1:A6", "3", "SUM"], 1],
  ["ROLLING", ["A1:A6", '"7D"', "SUM", "", "B1:B6"], 1],
  ["ROLLING", ["A1:A6", '"7D"', "SUM", "", "B1:B6", '"left"'], 1],
  ["ROMAN", ["1999", "TRUE"], 1],
  ["ROMAN", ["1999", "FALSE"], 1],
  ["ROMAN", ["1999", "2"], 1],
  ["FIRWIN", ["5", "0.3", '"hamming"', "TRUE"], 3],
  ["FIRWIN", ["5", "0.3", '"hamming"', "FALSE"], 3],
  ["FIRWIN", ["5", "0.3", '"hamming"', '"highpass"'], 3],
];

const withComputed = (args: readonly string[], at: number): string[] => args.map((arg, place) => (place === at ? computed(arg) : arg));

/** Whether an answer is a function's, not an error: a call that fails early would read its argument once without a fix. */
const isAnswer = (answer: FormulaValue | undefined): boolean =>
  Array.isArray(answer) ? answer.flat().some((cell) => typeof cell === "number") : typeof answer === "string" && /^[MDCLXVI]+$/.test(answer);

const callText = (name: string, args: readonly string[]): string => `${name}(${args.join(", ")})`;

describe("each call answers, so a single read is not an early failure's", () => {
  CALLS.forEach(([name, args, at]) => {
    it(callText(name, withComputed(args, at)), () => {
      assert.ok(isAnswer(callOf(name, withComputed(args, at)).answer));
    });
  });
});

/** ROLLING with the same calculation written as its window and its min_periods, answering 3 and then 2: each place
 *  must take its own calculation, so the call answers as ROLLING(values, 3, SUM, 2). */
function sharedTextCall(): FormulaValue | undefined {
  const draws = [3, 2];
  const context: FunctionContext = {
    functionName: "ROLLING",
    getCellValue: () => 0,
    getRangeValues: (range) => gridOf(range).flat(),
    getRangeGrid: gridOf,
    evaluateFormula: (formula) => (formula === "DRAW()" ? (draws.shift() ?? 0) : (VALUES.get(written(formula)) ?? GRIDS.get(written(formula))?.[0]?.[0] ?? 0)),
  };
  return functionRegistry.get("ROLLING")?.handler(["A1:A6", "DRAW()", "SUM", "DRAW()"], context);
}

describe("an argument written as a calculation is calculated once, and answers as written plainly", () => {
  it("ROLLING(A1:A6, DRAW(), SUM, DRAW()) calculates each place on its own: the window 3, min_periods 2", () => {
    assert.deepEqual(sharedTextCall(), callOf("ROLLING", ["A1:A6", "3", "SUM", "2"]).answer);
  });
  CALLS.forEach(([name, args, at]) => {
    const call = withComputed(args, at);
    it(callText(name, call), () => {
      const { answer, reads } = callOf(name, call);
      assert.equal(reads.filter((read) => read === call[at]).length, 1);
      assert.deepEqual(answer, callOf(name, args).answer);
    });
  });
});
