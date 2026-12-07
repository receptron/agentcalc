/**
 * A formula's text as Excel stores it, which is what FORMULATEXT answers: known function names,
 * references, TRUE/FALSE and error literals in upper case, an unquoted sheet name as the workbook spells
 * it, any other name as first spelled, numbers in decimal form as General writes them, no spaces before a `,` or beside a range's `:`, and no
 * unary `+` opening the formula before a number. String literals and quoted sheet names are kept. Pure.
 */

import { formulaTokens, isOther, type FormulaToken } from "./formulaTokens";
import { compactNumberText } from "./generalNumberText";
import { withoutRangeColonSpaces } from "./rangeColonSpaces";
import { sheetNameMatching } from "./sheetNames";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

export interface StoredFormulaWorkbook {
  isKnownFunction: (name: string) => boolean;
  sheetNames: readonly string[];
}

type WordRole = "call" | "sheet" | "reference" | "logical" | "name";

const CELL = /^\$?[A-Za-z]{1,3}\$?\d+$/;
const COLUMN = /^\$?[A-Za-z]{1,3}$/;
const LOGICAL = /^(?:TRUE|FALSE)$/i;

const isWordAt = (tokens: readonly FormulaToken[], at: number): boolean => tokens[at]?.kind === "word";

const isSheetEndAt = (tokens: readonly FormulaToken[], at: number): boolean => isWordAt(tokens, at) || tokens[at]?.kind === "sheet";

/** Whether the word at `at` names a sheet: before `!`, or opening a sheet span (`Sheet1:Sheet2!`, `Sheet1:'My Sheet'!`). */
const isSheetAt = (tokens: readonly FormulaToken[], at: number): boolean =>
  isOther(tokens[at + 1], "!") || (isOther(tokens[at + 1], ":") && isSheetEndAt(tokens, at + 2) && isOther(tokens[at + 3], "!"));

/** Whether the token at `at` is a column standing alone as one end of a column range. */
const isColumnAt = (tokens: readonly FormulaToken[], at: number): boolean =>
  isWordAt(tokens, at) && COLUMN.test(tokens[at]?.text ?? "") && !isOther(tokens[at + 1], "(") && !isSheetAt(tokens, at);

/** Whether the word at `at` is a cell (`a2`) or a column on either side of a `:` whose other side is one too (`c:c`). */
function isReferenceAt(tokens: readonly FormulaToken[], at: number): boolean {
  const word = tokens[at]?.text ?? "";
  if (CELL.test(word)) return true;
  if (!isColumnAt(tokens, at)) return false;
  return (isOther(tokens[at + 1], ":") && isColumnAt(tokens, at + 2)) || (isOther(tokens[at - 1], ":") && isColumnAt(tokens, at - 2));
}

function roleOf(tokens: readonly FormulaToken[], at: number): WordRole {
  if (isOther(tokens[at + 1], "(")) return "call";
  if (isSheetAt(tokens, at)) return "sheet";
  if (isReferenceAt(tokens, at)) return "reference";
  return LOGICAL.test(tokens[at]?.text ?? "") ? "logical" : "name";
}

/** The spelling a name keeps: the first one it is written with in the formula, compared without case. */
function firstSpelling(spellings: Map<string, string>, word: string): string {
  const key = word.toUpperCase();
  const first = spellings.get(key) ?? word;
  spellings.set(key, first);
  return first;
}

function storedWord(tokens: readonly FormulaToken[], at: number, workbook: StoredFormulaWorkbook, spellings: Map<string, string>): string {
  const word = tokens[at]?.text ?? "";
  const role = roleOf(tokens, at);
  if (role === "call" && workbook.isKnownFunction(word)) return word.toUpperCase();
  if (role === "sheet") return sheetNameMatching(workbook.sheetNames, word) ?? word;
  if (role === "reference" || role === "logical") return word.toUpperCase();
  return firstSpelling(spellings, word);
}

/** For each token, whether it is a space in a run of spaces that ends at a `,`. */
function spacesBeforeCommas(tokens: readonly FormulaToken[]): boolean[] {
  const dropped = tokens.map(() => false);
  tokens.reduceRight((beforeComma, token, at) => {
    dropped[at] = beforeComma && token.text === " ";
    return isOther(token, ",") || dropped[at] === true;
  }, false);
  return dropped;
}

/** Whether the token at `at` runs into a word or number beside it (`1e3E+3`, `1.5.5`), so rewriting it would move where tokens split. */
const touchesWordOrNumber = (tokens: readonly FormulaToken[], at: number): boolean =>
  [tokens[at - 1], tokens[at + 1]].some((beside) => beside?.kind === "word" || beside?.kind === "number");

/** A number literal in compact form (`.5` as `0.5`, `1e3` as `1000`); kept as written where that form would be
 *  scientific (no recorded case shows how Excel writes it), where it is past the largest number, or where it
 *  touches a word or number. */
function storedNumber(tokens: readonly FormulaToken[], at: number): string {
  const written = tokens[at]?.text ?? "";
  const value = Number(written);
  const compact = compactNumberText(value);
  return !Number.isFinite(value) || compact.includes("E") || touchesWordOrNumber(tokens, at) ? written : compact;
}

const isLeadingPlusBeforeNumber = (tokens: readonly FormulaToken[], at: number): boolean => at === 0 && isOther(tokens[0], "+") && tokens[1]?.kind === "number";

function storedToken(tokens: readonly FormulaToken[], at: number, workbook: StoredFormulaWorkbook, spellings: Map<string, string>): string {
  const token = tokens[at];
  if (token === undefined || isLeadingPlusBeforeNumber(tokens, at)) return "";
  if (token.kind === "word") return storedWord(tokens, at, workbook, spellings);
  if (token.kind === "number") return storedNumber(tokens, at);
  return token.kind === "error" ? token.text.toUpperCase() : token.text;
}

/** `formula` (with its `=`) as Excel stores it; text that is not a formula is answered as it is. */
export function storedFormula(formula: string, workbook: StoredFormulaWorkbook): string {
  if (!formula.startsWith("=")) return formula;
  const tokens = withoutRangeColonSpaces(formulaTokens(formula.slice(1), SPREADSHEET_ERRORS));
  const spellings = new Map<string, string>();
  const dropped = spacesBeforeCommas(tokens);
  return `=${tokens.map((_, at) => (dropped[at] === true ? "" : storedToken(tokens, at, workbook, spellings))).join("")}`;
}
