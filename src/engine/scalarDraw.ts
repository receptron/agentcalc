/** Whether a decider draws one value and no table, so a choice it decides is drawn once wherever it is calculated. Pure. */

import { formulaTokens, type FormulaToken } from "./formulaTokens";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

const SCALAR_DRAWS: ReadonlySet<string> = new Set(["RAND", "RANDBETWEEN"]);
const CELL = /^\$?[A-Z]{1,3}\$?\d+$/i;
const SCALAR_SYMBOL = /^[\s+\-*/^<>=(),%]$/;

/** Whether `decider` is PERMITTED as one drawing a value alone: only `RAND` and `RANDBETWEEN` calls, cells, numbers,
 *  arithmetic and comparison operators, brackets and commas. A range, an array, a sheet, a name or any other call may
 *  answer a table, which a choice takes element by element and may decide again. */
export function drawsScalarOnly(decider: string): boolean {
  const tokens = formulaTokens(decider, SPREADSHEET_ERRORS);
  return tokens.length > 0 && tokens.every((token, at) => isScalarToken(token, tokens[at + 1]));
}

const isScalarToken = ({ kind, text }: FormulaToken, next: FormulaToken | undefined): boolean => {
  if (kind === "number") return true;
  if (kind === "other") return SCALAR_SYMBOL.test(text);
  if (kind !== "word") return false;
  return next?.text === "(" ? SCALAR_DRAWS.has(text.toUpperCase()) : CELL.test(text);
};
