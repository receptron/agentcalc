/**
 * Whether formula text may name a sheet the workbook does not have, read from its text alone.
 */
import { calledNames } from "../answersAlike";
import { evaluatorFormTokens } from "../evaluatorFormTokens";
import { blankedLiterals } from "../percentOperator";
import { splitSheetReference } from "../sheetReference";
import { sheetNameMatching } from "../sheetNames";

/** Whether `text` may name a sheet missing from `sheetNames`: it writes one before a `!`, or calls INDIRECT, whose
 *  text may. Anything before a `!` that is no sheet's name counts as missing. */
export function mayNameMissingSheet(text: string, sheetNames: readonly string[] | undefined): boolean {
  if (calledNames(blankedLiterals(text)).some((name) => name.toUpperCase() === "INDIRECT")) return true;
  if (sheetNames === undefined) return false;
  const tokens = evaluatorFormTokens(text);
  return tokens.some((token, at) => tokens[at + 1]?.text === "!" && isMissingSheet(token.text, sheetNames));
}

// A cell after the written prefix lets the sheet reference reader read the prefix as it reads one.
const isMissingSheet = (written: string, sheetNames: readonly string[]): boolean => {
  const sheet = splitSheetReference(`${written}!A1`)?.sheetName;
  return sheet === undefined || sheetNameMatching(sheetNames, sheet) === null;
};
