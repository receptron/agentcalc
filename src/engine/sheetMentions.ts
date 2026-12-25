/** Whether a formula's text, in the evaluator's form, names a sheet the workbook lacks. Pure. */

import { evaluatorFormTokens } from "./evaluatorFormTokens";
import { formulaTokens, isOther, lastSolidIndex, type FormulaToken } from "./formulaTokens";
import { sheetNameMatching, unquotedSheetName } from "./sheetNames";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

const REF_ERROR_TEXT = "#REF!";
const NAMING_CALL = "INDIRECT";

/** Whether the token at `at` names a sheet before `!` that is not among `sheetNames`, or ends a span of sheets
 *  (`XX:Sheet2!A1`) rather than a range on one sheet written with its sheet at both ends. */
function namesMissingSheetAt(tokens: readonly FormulaToken[], at: number, sheetNames: readonly string[]): boolean {
  const token = tokens[at];
  if (token === undefined || (token.kind !== "word" && token.kind !== "sheet") || !isOther(tokens[at + 1], "!")) return false;
  const colon = lastSolidIndex(tokens, at);
  // Back past `:` and the range's first cell to its `!`: `Sheet2!A1 : Sheet2!A2` names one sheet twice.
  const firstCellSheetMark = lastSolidIndex(tokens, lastSolidIndex(tokens, colon));
  const endsSpan = isOther(tokens[colon], ":") && !isOther(tokens[firstCellSheetMark], "!");
  return endsSpan || sheetNameMatching(sheetNames, unquotedSheetName(token.text)) === null;
}

/** Whether the token at `at` names INDIRECT, called or passed as a function, which names its reference in text. */
const namesIndirectAt = (tokens: readonly FormulaToken[], at: number): boolean => tokens[at]?.kind === "word" && tokens[at]?.text.toUpperCase() === NAMING_CALL;

/** Whether `text` names a sheet not among `sheetNames`, or may: a span of sheets, another workbook's name or a
 *  structured reference in square brackets, INDIRECT, which names a reference in text, or a #REF! a missing sheet's span
 *  may already have been written as. */
export const mentionsMissingSheet = (text: string, sheetNames: readonly string[] | undefined): boolean =>
  tokensMentionMissingSheet(evaluatorFormTokens(text), sheetNames);

/** `mentionsMissingSheet` for a formula as a cell holds it, its literals in Excel's form (`"a""b"`). */
export const excelFormMentionsMissingSheet = (text: string, sheetNames: readonly string[] | undefined): boolean =>
  tokensMentionMissingSheet(formulaTokens(text, SPREADSHEET_ERRORS), sheetNames);

function tokensMentionMissingSheet(tokens: readonly FormulaToken[], sheetNames: readonly string[] | undefined): boolean {
  if (tokens.some((token, at) => (token.kind === "error" && token.text.toUpperCase() === REF_ERROR_TEXT) || namesIndirectAt(tokens, at))) return true;
  if (sheetNames === undefined) return false;
  return tokens.some((token, at) => (token.kind !== "text" && token.text.includes("[")) || namesMissingSheetAt(tokens, at, sheetNames));
}
