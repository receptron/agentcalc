/**
 * A number written in a formula or typed into a cell as Excel reads it: like number text
 * (`decimalTextValue`), the first 15 significant digits kept and the rest dropped. Pure.
 */

import { decimalTextValue } from "./decimalText";
import type { FormulaToken } from "./formulaTokens";

const SIGNIFICANT_DIGITS = 15;
const MANTISSA = /^[^Ee]*/;
const LEADING_ZEROS = /^0+/;
const TRAILING_ZEROS = /0+$/;

/** How many significant digits a number token writes: its mantissa's digits from the first nonzero to the last nonzero. */
export function significantDigitCount(numberText: string): number {
  const digits = (MANTISSA.exec(numberText)?.[0] ?? "").replace(".", "");
  return digits.replace(LEADING_ZEROS, "").replace(TRAILING_ZEROS, "").length;
}

const writesPastFifteen = (token: FormulaToken): boolean => token.kind === "number" && significantDigitCount(token.text) > SIGNIFICANT_DIGITS;

/** A number token as Excel reads it: past 15 significant digits, the value `decimalTextValue` reads from it, in
 *  JavaScript's shortest form; a token it cannot read (its exponent out of range) is left as written. */
export function literalAsRead(numberText: string): string {
  if (significantDigitCount(numberText) <= SIGNIFICANT_DIGITS) return numberText;
  const value = decimalTextValue(numberText);
  return value === null ? numberText : String(value);
}

const SIGN = /^[-+]?/;

/** A number typed into a cell (`-1234567890123456`, `1.5E3`), read as a literal is: past 15 significant digits, cut to 15. */
export function typedNumberValue(numberText: string): number {
  const sign = SIGN.exec(numberText)?.[0] ?? "";
  return Number(sign + literalAsRead(numberText.slice(sign.length)));
}

/** `tokens` with each number token past 15 significant digits read as Excel reads it; the same array when none is. */
export function tokensWithLiteralsAsRead(tokens: FormulaToken[]): FormulaToken[] {
  if (!tokens.some(writesPastFifteen)) return tokens;
  return tokens.map((token) => (writesPastFifteen(token) ? { kind: "number", text: literalAsRead(token.text) } : token));
}
