/**
 * Text in the evaluator's form (stringLiterals.ts: `\` escapes the next character in a literal, `\"` is a quote)
 * read by passes written for Excel's form, where a quote in a literal is doubled. Read as written, `"a\":S!A1"`
 * closes at the escaped quote and its text is taken for a reference. The passes read the text with each literal's
 * contents blanked, its length kept, so every offset into it is one into the text. Pure.
 */

import { isEscapedAt } from "./escapes";
import { endOfStringLiteral } from "./expressionText";
import { formulaTokens, type FormulaToken } from "./formulaTokens";
import { withRangeChainsBounded } from "./rangeChainBounds";
import { withSheetedChainsWritten } from "./rangeOperandBrackets";
import { withSheetNamedOnceAtEnds } from "./sheetRangeEnds";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";
import { endOfApostrophes } from "./stringLiterals";

const QUOTE = '"';
const APOSTROPHE = "'";
const BLANK = "_";
const SHEET_MARK = "!";
const RANGE_OPERATOR = ":";

/** A literal of the evaluator's form with its contents blanked: its opening quote, and its closing one if it has one. */
function blankedLiteral(literal: string, closed: boolean): string {
  const contents = literal.length - (closed ? 2 : 1);
  return QUOTE + BLANK.repeat(contents) + (closed ? QUOTE : "");
}

/** Where the piece of `text` starting at `start` ends: past a literal, a sheet name in apostrophes, or one character. */
function pieceEnd(text: string, start: number): number {
  const char = text[start];
  if (char === QUOTE) return endOfStringLiteral(text, start);
  return char === APOSTROPHE ? endOfApostrophes(text, start) : start + 1;
}

/** Whether the literal from `start` to `end` ends on its own closing quote rather than running out. */
const closesAt = (text: string, start: number, end: number): boolean => end - start > 1 && text[end - 1] === QUOTE && !isEscapedAt(text, end - 1);

/** `text`, in the evaluator's form, with each string literal's contents blanked; sheet names in apostrophes kept. */
export function withEvaluatorLiteralsBlanked(text: string): string {
  if (!text.includes(QUOTE)) return text;
  const pieces: string[] = [];
  const cursor = { at: 0 };
  while (cursor.at < text.length) {
    const end = pieceEnd(text, cursor.at);
    const piece = text.slice(cursor.at, end);
    pieces.push(text[cursor.at] === QUOTE ? blankedLiteral(piece, closesAt(text, cursor.at, end)) : piece);
    cursor.at = end;
  }
  return pieces.join("");
}

/** `text`, in the evaluator's form, as tokens: cut where Excel's grammar cuts its blanked reading, each token's text
 *  the text's own. */
export function evaluatorFormTokens(text: string): FormulaToken[] {
  const cursor = { at: 0 };
  return formulaTokens(withEvaluatorLiteralsBlanked(text), SPREADSHEET_ERRORS).map((token) => {
    const start = cursor.at;
    cursor.at += token.text.length;
    return { kind: token.kind, text: text.slice(start, cursor.at) };
  });
}

/** `withSheetNamedOnceAtEnds` over text in the evaluator's form: a range naming one sheet at both ends written with
 *  the sheet once, the literals left alone. */
export const withSheetNamedOnceInEvaluatorForm = (text: string): string =>
  text.includes(SHEET_MARK) ? withSheetNamedOnceAtEnds(text, withEvaluatorLiteralsBlanked(text)) : text;

/** The evaluator's own sheet passes over a formula in its form (`withSheetedChainsWritten`, then
 *  `withSheetNamedOnceAtEnds`), its literals left alone; `own` is the formula's sheet, null when unknown. */
export function withSheetsWrittenInEvaluatorForm(formula: string, own: string | null): string {
  if (!formula.includes(SHEET_MARK) || !formula.includes(RANGE_OPERATOR)) return formula;
  return withSheetNamedOnceInEvaluatorForm(withSheetedChainsWritten(formula, own, evaluatorFormTokens(formula)));
}

/** `withRangeChainsBounded` over text in the evaluator's form: each range chain bounded, the literals left alone. */
export function withRangeChainsBoundedInEvaluatorForm(text: string): string {
  const mayChain = text.indexOf(RANGE_OPERATOR) !== text.lastIndexOf(RANGE_OPERATOR);
  return mayChain && text.includes(QUOTE) ? withRangeChainsBounded(text, evaluatorFormTokens(text)) : withRangeChainsBounded(text);
}
