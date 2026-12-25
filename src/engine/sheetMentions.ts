/** Whether a formula's text, in the evaluator's form, names a sheet the workbook lacks. Pure. */

import { evaluatorFormTokens } from "./evaluatorFormTokens";
import { isOther, nextSolidToken, type FormulaToken } from "./formulaTokens";
import { sheetNameMatching, unquotedSheetName } from "./sheetNames";

const REF_ERROR_TEXT = "#REF!";
const NAMING_CALL = "INDIRECT";

/** Whether the token at `at` names a sheet before `!` that is not among `sheetNames`, or ends a span of sheets. */
function namesMissingSheetAt(tokens: readonly FormulaToken[], at: number, sheetNames: readonly string[]): boolean {
  const token = tokens[at];
  if (token === undefined || (token.kind !== "word" && token.kind !== "sheet") || !isOther(tokens[at + 1], "!")) return false;
  return isOther(tokens[at - 1], ":") || sheetNameMatching(sheetNames, unquotedSheetName(token.text)) === null;
}

/** Whether the token at `at` calls INDIRECT, which names its reference in text the scan cannot read. */
const callsIndirectAt = (tokens: readonly FormulaToken[], at: number): boolean =>
  tokens[at]?.kind === "word" && tokens[at]?.text.toUpperCase() === NAMING_CALL && isOther(nextSolidToken(tokens, at), "(");

/** Whether `text` names a sheet not among `sheetNames`, or may: a span of sheets, another workbook's name or a
 *  structured reference in square brackets, a reference named in text (INDIRECT), or a #REF! a missing sheet's span
 *  may already have been written as. */
export function mentionsMissingSheet(text: string, sheetNames: readonly string[] | undefined): boolean {
  const tokens = evaluatorFormTokens(text);
  if (tokens.some((token, at) => (token.kind === "error" && token.text.toUpperCase() === REF_ERROR_TEXT) || callsIndirectAt(tokens, at))) return true;
  if (sheetNames === undefined) return false;
  return tokens.some((token, at) => (token.kind !== "text" && token.text.includes("[")) || namesMissingSheetAt(tokens, at, sheetNames));
}
