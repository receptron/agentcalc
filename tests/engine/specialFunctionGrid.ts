// The special-function suites' scipy grids: each case a function's arguments written across A1:D1 and the value
// scipy (or mpmath, where scipy is loose) answers, checked case by case.

import assert from "node:assert/strict";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { isObject } from "./referenceTableCase.ts";

export const IDENTITY_TOLERANCE = 1e-12;
const COLUMNS = ["A1", "B1", "C1", "D1"];

export interface GridCase {
  function: string;
  args: readonly StoredCellValue[];
  expected: number | string;
  source?: string;
}

export const isGridCase = (value: unknown): value is GridCase =>
  isObject(value) &&
  typeof Reflect.get(value, "function") === "string" &&
  Array.isArray(Reflect.get(value, "args")) &&
  ["number", "string"].includes(typeof Reflect.get(value, "expected"));

/** Within IDENTITY_TOLERANCE of expected, relative to `scale` (the expected's own magnitude unless given). */
export const near = (actual: number, expected: number, scale = Math.abs(expected)): boolean =>
  Math.abs(actual - expected) <= IDENTITY_TOLERANCE * Math.max(scale, Number.MIN_VALUE);

/** The case's function over its arguments, read from the row they are written across. */
export const formulaFor = (testCase: GridCase): string => `=${testCase.function}(${testCase.args.map((_, index) => COLUMNS[index]).join(",")})`;

/** Every case answered, from its arguments written across row 1, as `closeEnough` accepts. */
export function expectOverGrid<Case extends GridCase>(
  name: string,
  cases: readonly Case[],
  formulaOf: (testCase: Case) => string,
  closeEnough: (testCase: Case, actual: CellValue | undefined) => boolean,
): void {
  cases.forEach((testCase) => {
    const actual = spilledBeside(formulaOf(testCase), [testCase.args])[0]?.[0];
    assert.ok(
      closeEnough(testCase, actual),
      `${name}(${testCase.args.join(", ")}): ${String(actual)} vs ${String(testCase.expected)} (${testCase.source ?? "scipy"})`,
    );
  });
}
