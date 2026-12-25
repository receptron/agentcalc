/**
 * Whether formula text may name a sheet the workbook does not have, read from its text alone.
 */
import { evaluatorFormTokens } from "../evaluatorFormTokens";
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
