// The five studies the argument and error tests of META.ANALYSIS spill beside, and the readers of a spill.

import { spilledBeside } from "./formulaAnswers.ts";
import { rowsOf } from "./scipyReference.ts";
import type { CellValue } from "../../src/engine/types.ts";

export const EFFECTS = [-0.89, -1.59, -1.35, -1.44, -0.22];
export const VARIANCES = [0.36, 0.19, 0.42, 0.02, 0.05];
export const LABELS = ["Ann", "Bo", "Cy", "Di", "Ed"];
export const spill = (formula: string, columns: readonly (readonly (number | string)[])[] = [EFFECTS, VARIANCES, LABELS]): CellValue[][] =>
  spilledBeside(formula, rowsOf(columns));
export const answer = (formula: string, columns?: readonly (readonly (number | string)[])[]): CellValue => spill(formula, columns)[0]?.[0] ?? "";
