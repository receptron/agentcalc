/**
 * Whether formula text may name a sheet the workbook does not have, or another workbook, read from its text alone.
 */
import { evaluatorFormTokens } from "../evaluatorFormTokens";
import { blankedLiterals } from "../percentOperator";
import { splitSheetReference } from "../sheetReference";
import { sheetNameMatching } from "../sheetNames";

/** Whether `text` writes, before a `!`, a sheet missing from `sheetNames`; anything there that is no sheet's name counts. */
export function writesMissingSheet(text: string, sheetNames: readonly string[] | undefined): boolean {
  if (sheetNames === undefined) return false;
  const tokens = evaluatorFormTokens(text);
  return tokens.some((token, at) => tokens[at + 1]?.text === "!" && isMissingSheet(token.text, sheetNames));
}

// A cell after the written prefix lets the sheet reference reader read the prefix as it reads one.
const isMissingSheet = (written: string, sheetNames: readonly string[]): boolean => {
  const sheet = splitSheetReference(`${written}!A1`)?.sheetName;
  return sheet === undefined || sheetNameMatching(sheetNames, sheet) === null;
};

/** Whether `text` writes a bracket outside its text literals, as a cell of another workbook (`[1]S!A1`) is written. */
export const writesBracket = (text: string): boolean => blankedLiterals(text).includes("[");
