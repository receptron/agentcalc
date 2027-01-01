/**
 * A formula's text cut into the tokens Excel's grammar reads: quoted text and sheet names, error
 * literals, words, numbers, and single characters for everything else. Pure.
 */

import { bareSheetNameAt } from "./sheetReference";
import { NAME_CHARACTERS } from "./nameCharacters";

/** What a token is: a text literal, a quoted sheet name, an error literal, a word (a function, name, address or bare sheet name), a number, or anything else (operators, brackets, spaces). */
export type FormulaTokenKind = "text" | "sheet" | "error" | "word" | "number" | "other";

/** One piece of a formula's text. */
export interface FormulaToken {
  /** What the piece is. */
  kind: FormulaTokenKind;
  /** The piece as written. */
  text: string;
}

// The error literals every Excel reads in a formula; the engine also reads its own (`#SPILL!`, `#CALC!`).
const EXCEL_ERROR_LITERALS: readonly string[] = ["#DIV/0!", "#VALUE!", "#NULL!", "#NAME?", "#NUM!", "#REF!", "#N/A"];

export const WORD = new RegExp(String.raw`[\p{L}_$\\][${NAME_CHARACTERS}$\\]*`, "uy");
export const NUMBER = /\d+(?:\.\d*)?(?:[Ee][+-]?\d+)?|\.\d+(?:[Ee][+-]?\d+)?/y;
export const QUOTED: Readonly<Record<string, RegExp>> = { '"': /"(?:[^"]|"")*(?:"|$)/y, "'": /'(?:[^']|'')*(?:'|$)/y };

/** What `pattern` (sticky) matches at `start`, or undefined. */
export function matchAt(pattern: RegExp, text: string, start: number): string | undefined {
  pattern.lastIndex = start;
  return pattern.exec(text)?.[0];
}

/** The length of a quoted run starting at `start`, a doubled quote inside it read as one. */
function quotedLength(text: string, start: number): number {
  const pattern = QUOTED[text[start] ?? ""];
  return (pattern === undefined ? undefined : matchAt(pattern, text, start)?.length) ?? text.length - start;
}

/** The token starting at `start`. */
function tokenAt(text: string, start: number, errorLiterals: readonly string[]): FormulaToken {
  const char = text[start] ?? "";
  if (char === '"') return { kind: "text", text: text.slice(start, start + quotedLength(text, start)) };
  if (char === "'") return { kind: "sheet", text: text.slice(start, start + quotedLength(text, start)) };
  const error = char === "#" ? errorLiterals.find((literal) => text.slice(start, start + literal.length).toUpperCase() === literal) : undefined;
  if (error !== undefined) return { kind: "error", text: text.slice(start, start + error.length) };
  // A sheet name is read whole, so `Z0日!B1` is not cut into the cell `Z0`.
  const sheetName = bareSheetNameAt(text, start);
  if (sheetName !== null) return { kind: "word", text: sheetName };
  const word = matchAt(WORD, text, start);
  if (word !== undefined) return { kind: "word", text: word };
  const number = matchAt(NUMBER, text, start);
  return number === undefined ? { kind: "other", text: char } : { kind: "number", text: number };
}

/** A formula's text as tokens; joined, they are the text again. Iterative, so a long formula cannot overflow the stack. */
export function formulaTokens(text: string, errorLiterals: readonly string[] = EXCEL_ERROR_LITERALS): FormulaToken[] {
  const tokens: FormulaToken[] = [];
  let start = 0;
  while (start < text.length) {
    const token = tokenAt(text, start, errorLiterals);
    tokens.push(token);
    start += token.text.length;
  }
  return tokens;
}

export const isOther = (token: { kind: string; text: string } | undefined, char: string): boolean => token?.kind === "other" && token.text === char;

export const otherText = (token: { kind: string; text: string } | undefined): string | null => (token?.kind === "other" ? token.text : null);

export const isWhitespace = (token: { text: string }): boolean => token.text.trim() === "";

/** The token after `index` that is not whitespace, as a call's `(` may follow its name after spaces. */
export const nextSolidToken = (tokens: readonly FormulaToken[], index: number): FormulaToken | undefined =>
  tokens.slice(index + 1).find((token) => !isWhitespace(token));

/** The index of the last token before `index` that is not whitespace, or -1. */
export const lastSolidIndex = (tokens: readonly FormulaToken[], index: number): number => tokens.slice(0, index).findLastIndex((token) => !isWhitespace(token));

/** Where each token starts in the text it was cut from. */
export function tokenStarts(tokens: readonly FormulaToken[]): number[] {
  const starts: number[] = [];
  tokens.reduce((at, token) => {
    starts.push(at);
    return at + token.text.length;
  }, 0);
  return starts;
}
