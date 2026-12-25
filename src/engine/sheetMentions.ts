/** Whether a formula's text, in the evaluator's form, names a sheet the workbook lacks. Pure. */

import { evaluatorFormTokens } from "./evaluatorFormTokens";
import { formulaTokens, isOther, isWhitespace, type FormulaToken } from "./formulaTokens";
import { sheetNameMatching, unquotedSheetName } from "./sheetNames";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

const REF_ERROR_TEXT = "#REF!";
const NAMING_CALL = "INDIRECT";

/** Whether the token at `at` names a sheet before `!` that is not among `sheetNames`, or ends a span of sheets
 *  (`XX:Sheet2!A1`) rather than a range on one sheet written with its sheet at both ends. */
function namesMissingSheetAt(tokens: readonly FormulaToken[], at: number, sheetNames: readonly string[]): boolean {
  const token = tokens[at];
  if (token === undefined || (token.kind !== "word" && token.kind !== "sheet") || !isOther(tokens[at + 1], "!")) return false;
  return endsSheetSpan(tokens, at) || sheetNameMatching(sheetNames, unquotedSheetName(token.text)) === null;
}

/** Whether the sheet name at `at` follows `:` closing a span of sheets, not a range whose first cell names its sheet
 *  too (`Sheet2!A1 : Sheet2!A2`). */
function endsSheetSpan(tokens: readonly FormulaToken[], at: number): boolean {
  const colon = solidBefore(tokens, at);
  return isOther(tokens[colon], ":") && !isOther(tokens[solidBefore(tokens, solidBefore(tokens, colon))], "!");
}

/** The index of the last token before `index` that is not whitespace, -1 for none; walks back only over whitespace. */
function solidBefore(tokens: readonly FormulaToken[], index: number): number {
  let previous = index - 1;
  while (isSpaceAt(tokens, previous)) previous -= 1;
  return previous;
}

const isSpaceAt = (tokens: readonly FormulaToken[], at: number): boolean => {
  const token = tokens[at];
  return token !== undefined && isWhitespace(token);
};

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
