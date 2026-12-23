/**
 * An argument a function reads first as a table and then again as values or as one value: the second reading of
 * the same text is answered from the table, so the calculation runs once (a draw is taken once).
 */

import { answersTable, type FunctionContext } from "../registry";
import { isSoleReference } from "../spillCandidate";
import { stripOuterParens } from "../outerParens";
import type { CellValue } from "../types";

/** `read`, its first call for `text` answered by `answer` instead, when there is one. */
function firstReadOf<T>(text: string, answer: T | undefined, read: ((formula: string) => T) | undefined): ((formula: string) => T) | undefined {
  if (answer === undefined || read === undefined) return read;
  const served = { done: false };
  return (formula) => {
    if (served.done || formula.trim() !== text) return read(formula);
    served.done = true;
    return answer;
  };
}

/** `context` with the next reading of `arg` as one value (`evaluateFormula`) or as values keeping blanks answered from
 *  `grid`, the table that reading of `arg` gave (`gridArg`). One value comes from a one-cell table. Values come only
 *  for a table expression, which that reading calculates to the same cells (blank elements as 0); for anything else
 *  it calculates nothing. A reference is read as written: its blank cell is "" in the table but 0 as one value. */
export function withTableRead(context: FunctionContext, arg: string, grid: CellValue[][]): FunctionContext {
  const text = arg.trim();
  if (isSoleReference(stripOuterParens(text))) return context;
  const cells = grid.flat();
  const values = answersTable(text) ? cells : undefined;
  return {
    ...context,
    evaluateFormula: firstReadOf(text, cells.length === 1 ? cells[0] : undefined, context.evaluateFormula) ?? context.evaluateFormula,
    getRangeValuesKeepingBlanks: firstReadOf(text, values, context.getRangeValuesKeepingBlanks),
  };
}
