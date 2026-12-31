// Answers shown as a cell shows them: an error by its code. And a formula written in A4 below A1 = 1, A2 blank, A3 = 3.

import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

/** The answer's error code, or the answer itself. */
export const shown = (answer: CellValue): CellValue => (isSpreadsheetErrorValue(answer) ? answer.code : answer);

/** A1 = 1, A2 blank, A3 = 3: the formula is written in A4. */
export const GAP_ROWS: StoredCellValue[][] = [[1], [""], [3]];

/** What `formula` in A4 below `GAP_ROWS` shows while RAND answers `script` in turn, and how many draws it took. */
export const drawnBelowGap = (formula: string, script: readonly number[]): { answer: CellValue; draws: number } => {
  const { answer, draws } = withScriptedDraws(script, () => valueBelow(GAP_ROWS, formula));
  return { answer: shown(answer), draws };
};
