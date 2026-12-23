// What the read-once suites share: an argument written as a calculation, and one call of a function through a mock
// context that records every argument it calculated or read as a table.

import "../../src/engine/index.ts";
import { functionRegistry, type FunctionContext } from "../../src/engine/registry.ts";
import type { CellValue, FormulaValue } from "../../src/engine/types.ts";

/** An argument written as a calculation that answers what `arg` does. */
export const computed = (arg: string): string => `ID(${arg})`;
export const written = (formula: string): string => (formula.startsWith("ID(") ? formula.slice("ID(".length, -1) : formula);

/** The mock sheet: its references' cells, what a written value answers, and how a range reads as a table and as values. */
export interface MockSheet {
  grids: ReadonlyMap<string, CellValue[][]>;
  values: ReadonlyMap<string, CellValue>;
  gridOf: (range: string) => CellValue[][];
  valuesOf: (range: string) => CellValue[];
}

/** One call of `name`, and how many times each argument was calculated or read as a table. */
export function callOf(sheet: MockSheet, name: string, args: readonly string[]): { answer: FormulaValue | undefined; reads: string[] } {
  const reads: string[] = [];
  const context: FunctionContext = {
    functionName: name,
    getCellValue: () => 0,
    getRangeValues: (range) => {
      reads.push(range);
      return sheet.valuesOf(range);
    },
    getRangeGrid: (range) => {
      reads.push(range);
      return sheet.gridOf(range);
    },
    evaluateFormula: (formula) => {
      reads.push(formula);
      return sheet.values.get(written(formula)) ?? sheet.grids.get(written(formula))?.[0]?.[0] ?? 0;
    },
  };
  return { answer: functionRegistry.get(name)?.handler([...args], context), reads };
}

/** `callOf` bound to one suite's sheet. */
export const callerOn =
  (sheet: MockSheet) =>
  (name: string, args: readonly string[]): ReturnType<typeof callOf> =>
    callOf(sheet, name, args);

/** Whether an answer is a number or holds one, not an error: a call that fails early would read each argument once without a fix. */
export const isNumericAnswer = (answer: FormulaValue | undefined): boolean =>
  Array.isArray(answer) ? answer.flat().some((cell) => typeof cell === "number") : typeof answer === "number";
