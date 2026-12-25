/**
 * Whether formula text may name a sheet the workbook does not have, read from its text alone.
 */
import { calledNames } from "../answersAlike";
import { evaluatorFormTokens } from "../evaluatorFormTokens";
import { blankedLiterals } from "../percentOperator";
import { splitSheetReference } from "../sheetReference";
import { sheetNameMatching } from "../sheetNames";

/** Whether `text` calls INDIRECT, whose text may name any sheet. */
export const callsIndirect = (text: string): boolean => calledNames(blankedLiterals(text)).some((name) => name.toUpperCase() === "INDIRECT");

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
