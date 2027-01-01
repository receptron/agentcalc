// A formula beside or below a column of stored values on one sheet, answered while RAND answers a script.

import { answerInB1, ONE_TO_FOUR, rowsBelowColumn } from "./columnBelow.ts";
import { withCyclingRand, withScriptedDraws } from "./scriptedDraws.ts";
import type { CellValue } from "../../src/engine/types.ts";

/** RAND answers that pick a union's first area, then its second. */
export const AREA_ONE_FIRST = [0.1, 0.9];
/** RAND answers that pick a union's second area, then its first. */
export const AREA_TWO_FIRST = [0.9, 0.1];

/** What `formula` below A1:A4 holding 1 to 4 answers with RAND answering `draws` round and round, and how many times RAND was called. */
export function drawnAnswer(formula: string, draws: readonly number[]): { answer: CellValue; draws: number } {
  const drawn = withCyclingRand(draws, () => rowsBelowColumn(ONE_TO_FOUR, formula));
  return { answer: drawn.answer[0]?.[0] ?? null, draws: drawn.draws };
}

/** The answer of `formula` beside a column holding `column`, `RAND()` answering `draws` in turn, and the draws taken. */
export function drawnInB1(
  formula: string,
  draws: readonly number[],
  column: readonly (string | number | null)[] = ONE_TO_FOUR,
): { answer: CellValue; draws: number } {
  return withScriptedDraws(draws, () => answerInB1(column, formula));
}
