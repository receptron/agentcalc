// Small builders for hand-written QUADPROG programs, and QUADPROG's answer mapped back from a rescaled program.

import assert from "node:assert/strict";
import { solveQuadraticProgram, type QuadraticProgramSpec } from "../../src/engine/functions/quadratic-program-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";

export const none = { coefficients: [], rhs: [] };
export const box = (lower: number, upper: number, n: number): QuadraticProgramSpec["bounds"] => Array.from({ length: n }, () => ({ lower, upper }));
export const zero = (n: number): number[][] => Array.from({ length: n }, () => Array.from({ length: n }, () => 0));

/** QUADPROG's answer to `solved`, each entry times its factor in `variableScales` (1 when none). */
export function mappedAnswer(solved: QuadraticProgramSpec, variableScales: readonly number[] = []): number[] {
  const answer = solveQuadraticProgram(solved);
  assert.ok(!isSpreadsheetErrorValue(answer), "solved");
  return answer.x.map((value, j) => value * (variableScales[j] ?? 1));
}
