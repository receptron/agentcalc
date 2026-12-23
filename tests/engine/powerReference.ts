// What the statsmodels power suites share: a fixture case, the answer of a formula alone, and the tolerances.

import type { CellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";

// statsmodels' power is good to the last digits; its solved n and effect sizes stop at its root finder's tolerance.
export const POWER_TOLERANCE = 1e-12;
export const SOLVED_TOLERANCE = 2e-5;

export const one = (formula: string): CellValue => spilledBeside(formula, [[""]])[0]?.[0] ?? "";

/** A fixture case: a formula, what statsmodels answers, and whether that answer was solved for. */
export interface PowerCase {
  formula: string;
  expected: number;
  solved: boolean;
}

export const isPowerCase = (value: unknown): value is PowerCase =>
  typeof value === "object" &&
  value !== null &&
  typeof Reflect.get(value, "formula") === "string" &&
  typeof Reflect.get(value, "expected") === "number" &&
  typeof Reflect.get(value, "solved") === "boolean";
