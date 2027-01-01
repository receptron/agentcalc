/**
 * The cell formulas read whole as a LET body is (EvaluatorContext.keepsOneCellTable), so a call lifted over a one-cell
 * array answers one cell, as it does in Excel and in the formula's LET form (`=SEQUENCE({2})` is 1).
 */

import { answersAlikeEachTime } from "./alikeEachTime";

/** Whether a cell formula, as written and as evaluated, is read keeping a one-cell table: it names no defined name or
 *  table (`written` is null where it does), calls only built-ins other than database functions, and writes no drawing,
 *  sampling or clock name and no name handed by name. Any other formula is read as before. */
export const readsKeepingOneCell = (written: string | null, evaluated: string): boolean =>
  written !== null && answersAlikeEachTime(written) && answersAlikeEachTime(evaluated);
