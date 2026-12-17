/**
 * Excel's postfix `%` (`=A1*10%`) → a division by 100 the evaluator can run.
 *
 * Each `%` outside a string literal divides the operand right before it: a number, a reference,
 * a name, a string literal, a bracketed group or a call. The division is bracketed, because `%` binds tighter than
 * every other operator (`=2^50%` is 2^0.5, `=-50%` is -0.5).
 */

import { errorStartBefore } from "./errorLiterals";
import { endOfStringLiteral } from "./expressionText";
import { UNQUOTED_SHEET_NAME_CHARACTERS } from "./sheetReference";

// A sheet name may hold letters and digits of any script (`日本!B1%`).
const OPERAND_CHAR = new RegExp(`[${UNQUOTED_SHEET_NAME_CHARACTERS}$!:]`, "u");
const NAME_RUN = new RegExp(`[${UNQUOTED_SHEET_NAME_CHARACTERS}$!:]*$`, "u");
const SIGNED_EXPONENT = /\d[eE][+-]$/;

/** `text` with the inside of each string literal blanked to `_`, the length unchanged, so the
 *  brackets of a literal (`LEN(")")`) do not pair with the formula's own. */
export function blankedLiterals(text: string): string {
  const pieces: string[] = [];
  const cursor = { at: 0 };
  while (cursor.at < text.length) {
    const char = text[cursor.at] ?? "";
    const end = char === '"' || char === "'" ? endOfStringLiteral(text, cursor.at) : cursor.at + 1;
    const length = end - cursor.at;
    pieces.push(length > 1 ? char + "_".repeat(length - 2) + (text[end - 1] ?? "") : char);
    cursor.at = end;
  }
  return pieces.join("");
}

/** Where the group that closes at `closeIndex` opens, or -1 when the brackets do not pair up. */
function openingBracketOf(text: string, closeIndex: number): number {
  const depth = { value: 0 };
  const positions = Array.from({ length: closeIndex + 1 }, (_, offset) => closeIndex - offset);
  const open = positions.find((index) => {
    if (text[index] === ")") depth.value++;
    if (text[index] === "(") depth.value--;
    return depth.value === 0;
  });
  return open ?? -1;
}

/** Where the quoted sheet name that closes at `closeIndex` opens: the nearest `'` before it that
 *  is not one of a doubled `''`, the escape for a quote inside the name (`'O''Brien'`). */
function openingQuoteOf(text: string, closeIndex: number): number {
  const quote = text.lastIndexOf("'", closeIndex - 1);
  return quote > 0 && text[quote - 1] === "'" ? openingQuoteOf(text, quote - 1) : quote;
}

/** Start of the name, reference or number that ends just before `end` — `'My Sheet'!A1` and
 *  `1E-3` included, whose quote and sign are not name characters. */
function startOfNameBefore(text: string, end: number): number {
  const start = end - (NAME_RUN.exec(text.slice(0, end))?.[0].length ?? 0);
  if (text[start] === "!" && text[start - 1] === "'") return openingQuoteOf(text, start - 1);
  if (SIGNED_EXPONENT.test(text.slice(0, start))) return startOfNameBefore(text, start - 1);
  return start;
}

/** Where the operand of a `%` written right after `text` starts, or -1 when nothing is there. */
export function percentOperandStart(text: string): number {
  const plain = blankedLiterals(text);
  const end = plain.trimEnd().length;
  const last = plain[end - 1];
  // An error value is one operand, though its `#`, `/` and `!` are no name characters: `=#N/A%`.
  const error = errorStartBefore(plain.slice(0, end));
  if (error !== -1) return error;
  // A string literal is one operand too: `="7"%` is 0.07.
  if (last === '"') return plain.lastIndexOf('"', end - 2);
  if (last === ")") {
    const open = openingBracketOf(plain, end - 1);
    return open === -1 ? -1 : startOfNameBefore(plain, open);
  }
  return last !== undefined && OPERAND_CHAR.test(last) ? startOfNameBefore(plain, end) : -1;
}

/** Where the operand of a `%` after `text` starts when it ends a range chain: `:` binds tighter than `%`, so the operand
 *  is the whole chain (`(A1):(3)%` divides `(A1):(3)`), not the part after its last `:`. */
function percentChainStart(text: string): number {
  const start = percentOperandStart(text);
  if (start === -1 || blankedLiterals(text)[start] !== ":") return start;
  const before = percentChainStart(text.slice(0, start));
  return before === -1 ? start : before;
}

/** `text` with the operand it ends on divided by 100, or `text` and the `%` when there is none. */
function withPercentApplied(text: string): string {
  const start = percentChainStart(text);
  if (start === -1) return `${text}%`;
  const end = text.trimEnd().length;
  return `${text.slice(0, start)}(${text.slice(start, end)}/100)`;
}

/** `formula` with every postfix `%` outside a string literal written as a division by 100. A `%`
 *  with no operand before it is left as written, so the formula stays as malformed as it was. */
export function percentAsDivision(formula: string): string {
  if (!formula.includes("%")) return formula;
  const pieces: string[] = [];
  const cursor = { at: 0 };
  while (cursor.at < formula.length) {
    const char = formula[cursor.at] ?? "";
    const isQuote = char === '"' || char === "'";
    const end = isQuote ? endOfStringLiteral(formula, cursor.at) : cursor.at + 1;
    if (char === "%") pieces.splice(0, pieces.length, withPercentApplied(pieces.join("")));
    else pieces.push(formula.slice(cursor.at, end));
    cursor.at = end;
  }
  return pieces.join("");
}
