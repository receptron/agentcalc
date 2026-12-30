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

/** QUADPROG_SEED=925807: five rows fix the optimum (−2, −2, 1, 1, 0) through an ill-conditioned system. */
export const roundedVertex: QuadraticProgramSpec = {
  q: [
    [29, 3, -1, -13, 9],
    [3, 18, 9, -12, 9],
    [-1, 9, 54, 21, 15],
    [-13, -12, 21, 26, -3],
    [9, 9, 15, -3, 9],
  ],
  c: [4, 4, 1, -2, 4],
  inequalities: {
    coefficients: [
      [0, -5, 5, -1, -1],
      [5, 3, 5, -3, -2],
      [-3, 2, 2, 0, 5],
    ],
    rhs: [14, -14, 4],
  },
  equalities: {
    coefficients: [
      [3, -4, -5, 0, -1],
      [-1, 0, 4, -1, 3],
    ],
    rhs: [-3, 5],
  },
  bounds: [
    { lower: -3, upper: -1 },
    { lower: -4, upper: 0 },
    { lower: -1, upper: 3 },
    { lower: 0, upper: 3 },
    { lower: -2, upper: 2 },
  ],
};

/** The point roundedVertex was drawn round, its optimum. */
export const roundedVertexPoint = [-2, -2, 1, 1, 0];
