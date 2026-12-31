/**
 * String literals as a formula is written, and as the evaluator reads them.
 *
 * Excel writes a quote inside a literal as two (`"a""b"` is a"b) and gives `\` no meaning
 * (`"C:\"`). The evaluator's literals are JS ones, `\` escaping the next character, because a
 * cell's text is written into an expression that way (`renderOperand`) and `new Function` reads it
 * back. A written formula is put in that form once, before it is evaluated; a literal read back
 * as text goes through `literalText`.
 */

import { endOfStringLiteral, renderOperand } from "./expressionText";

const QUOTE = '"';
const APOSTROPHE = "'";

/** Where the Excel literal opening at `start` ends (past its closing quote), and its text. */
function readExcelLiteral(formula: string, start: number): { end: number; text: string; closed: boolean } {
  const pieces: string[] = [];
  const cursor = { at: start + 1 };
  while (cursor.at < formula.length) {
    const char = formula[cursor.at] ?? "";
    if (char === QUOTE && formula[cursor.at + 1] !== QUOTE) return { end: cursor.at + 1, text: pieces.join(""), closed: true };
    pieces.push(char);
    cursor.at += char === QUOTE ? 2 : 1;
  }
  return { end: formula.length, text: pieces.join(""), closed: false };
}

/** Where the Excel literal opening at `start` ends, past its closing quote; the text's end when it is never closed. */
export const endOfExcelLiteral = (formula: string, start: number): number => readExcelLiteral(formula, start).end;

/** Where the `'…'` opening at `start` ends: a sheet name, `''` standing for one `'`. */
export function endOfApostrophes(formula: string, start: number): number {
  const cursor = { at: start + 1 };
  while (cursor.at < formula.length) {
    if (formula[cursor.at] === APOSTROPHE && formula[cursor.at + 1] !== APOSTROPHE) return cursor.at + 1;
    cursor.at += formula[cursor.at] === APOSTROPHE ? 2 : 1;
  }
  return formula.length;
}

/** The literal opening at `start`, written in the evaluator's form. An unclosed one stays unclosed. */
function internalLiteralAt(formula: string, start: number): { end: number; written: string } {
  const literal = readExcelLiteral(formula, start);
  const rendered = renderOperand(literal.text);
  return { end: literal.end, written: literal.closed ? rendered : rendered.slice(0, -1) };
}

/** `formula` as written in a cell (Excel's literals) in the form the evaluator reads. Text
 *  between apostrophes, a sheet name, is left as it is. */
export function internalLiterals(formula: string): string {
  const pieces: string[] = [];
  const cursor = { at: 0 };
  while (cursor.at < formula.length) {
    const char = formula[cursor.at] ?? "";
    const literal = char === QUOTE ? internalLiteralAt(formula, cursor.at) : null;
    const end = literal?.end ?? (char === APOSTROPHE ? endOfApostrophes(formula, cursor.at) : cursor.at + 1);
    pieces.push(literal?.written ?? formula.slice(cursor.at, end));
    cursor.at = end;
  }
  return pieces.join("");
}

/** Where quoted text opening at `start` (either quote) ends, by the rule of the form the text is written in. */
export type QuoteRule = (text: string, start: number) => number;

/** The evaluator's form: `\` escapes the next character, so an escaped quote does not close the text. */
export const EVALUATOR_QUOTES: QuoteRule = endOfStringLiteral;

/** A formula as a cell holds it: a quote written twice stands for one, and `\` is a character like any other. */
export const EXCEL_QUOTES: QuoteRule = (text, start) => (text[start] === APOSTROPHE ? endOfApostrophes(text, start) : endOfExcelLiteral(text, start));

const ESCAPED_CHARACTERS: Readonly<Record<string, string>> = { n: "\n", r: "\r", u2028: "\u2028", u2029: "\u2029" };

/** Whether `operand` is one string literal in the evaluator's form and nothing else. It must end on
 *  the quote it opened with: an unclosed `"abc` also runs to the end, and taken as a literal it lost
 *  its last letter. */
export const isLoneLiteral = (operand: string): boolean =>
  (operand.startsWith(QUOTE) || operand.startsWith(APOSTROPHE)) && operand.endsWith(operand[0] ?? "") && endOfStringLiteral(operand, 0) === operand.length;

/** The text of a literal in the evaluator's form, quotes included: `"a\"b"` is a"b. */
export function literalText(literal: string): string {
  return literal.slice(1, -1).replace(/\\(u202[89]|.)/gs, (_, escaped: string) => ESCAPED_CHARACTERS[escaped] ?? escaped);
}

/** `text` with the inside of each literal, ended as `quotes` says, blanked to `_`, the length unchanged. */
export function blankedLiteralsBy(text: string, quotes: QuoteRule): string {
  const pieces: string[] = [];
  const cursor = { at: 0 };
  while (cursor.at < text.length) {
    const char = text[cursor.at] ?? "";
    const end = char === '"' || char === "'" ? quotes(text, cursor.at) : cursor.at + 1;
    pieces.push(end - cursor.at > 1 ? char + "_".repeat(end - cursor.at - 2) + (text[end - 1] ?? "") : char);
    cursor.at = end;
  }
  return pieces.join("");
}
