/** Whether a formula's text names, anywhere in it, a sheet the workbook lacks. Pure. */

import { formulaTokens, isOther } from "./formulaTokens";
import { sheetNameMatching, unquotedSheetName } from "./sheetNames";

/** Whether `text` names a sheet not among `sheetNames`, or may (another workbook's name or a structured reference,
 *  written in square brackets); never when the sheets are not known. */
export function mentionsMissingSheet(text: string, sheetNames: readonly string[] | undefined): boolean {
  if (sheetNames === undefined || !text.includes("!")) return false;
  const tokens = formulaTokens(text);
  if (tokens.some((token) => token.kind !== "text" && token.text.includes("["))) return true;
  return tokens.some(
    (token, at) =>
      (token.kind === "word" || token.kind === "sheet") &&
      isOther(tokens[at + 1], "!") &&
      sheetNameMatching(sheetNames, unquotedSheetName(token.text)) === null,
  );
}
