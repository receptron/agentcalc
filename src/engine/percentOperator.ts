/**
 * Excel's postfix `%` (`=A1*10%`) → a division by 100 the evaluator can run.
 *
 * Each `%` outside a string literal divides the operand right before it: a number, a reference,
 * a name, a string literal, a bracketed group, a call, or a range chain joined by `:`, which binds tighter than `%`.
 * The division is bracketed, because `%` binds tighter than `^` and a leading minus (`=2^50%` is 2^0.5, `=-50%` is
 * -0.5).
 */

import { errorStartBefore } from "./errorLiterals";
import { endOfStringLiteral } from "./expressionText";
import { UNQUOTED_SHEET_NAME_CHARACTERS } from "./sheetReference";
import { isSoleRangeReference } from "./spillCandidate";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

// A sheet name may hold letters and digits of any script (`日本!B1%`).
const OPERAND_CHAR = new RegExp(`[${UNQUOTED_SHEET_NAME_CHARACTERS}$!:]`, "u");
const SIGNED_EXPONENT = /\d[eE][+-]$/;
const SIGNED_EXPONENT_LENGTH = 3;
const SURROGATE_PAIR = /^[\uD800-\uDBFF][\uDC00-\uDFFF]$/;
const WHITE_SPACE = /\s/;
const PERCENT_CLOSE = "/100)";
const LONGEST_ERROR_LENGTH = Math.max(...SPREADSHEET_ERRORS.map((code) => code.length));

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

/** Where the group that closes at `closeIndex` opens, or -1 when the brackets do not pair up. Reads back only as far
 *  as that bracket, so a walk over a chain of groups reads each once. */
function openingBracketOf(text: string, closeIndex: number): number {
  const scan = { at: closeIndex, depth: 0 };
  while (scan.at >= 0) {
    if (text[scan.at] === ")") scan.depth++;
    if (text[scan.at] === "(") scan.depth--;
    if (scan.depth === 0) return scan.at;
    scan.at--;
  }
  return -1;
}

/** Where the quoted sheet name that closes at `closeIndex` opens: the nearest `'` before it that
 *  is not one of a doubled `''`, the escape for a quote inside the name (`'O''Brien'`). */
function openingQuoteOf(text: string, closeIndex: number): number {
  const quote = text.lastIndexOf("'", closeIndex - 1);
  return quote > 0 && text[quote - 1] === "'" ? openingQuoteOf(text, quote - 1) : quote;
}

/** The character, a surrogate pair read whole, that ends just before `end`. */
function characterBefore(text: string, end: number): string {
  const pair = text.slice(Math.max(0, end - 2), end);
  return SURROGATE_PAIR.test(pair) ? pair : text.slice(Math.max(0, end - 1), end);
}

/** Where the run of operand characters that ends just before `end` starts. */
function startOfOperandRun(text: string, end: number): number {
  const scan = { at: end, char: characterBefore(text, end) };
  while (scan.at > 0 && OPERAND_CHAR.test(scan.char)) {
    scan.at -= scan.char.length;
    scan.char = characterBefore(text, scan.at);
  }
  return scan.at;
}

/** `end` moved back over the white space before it. */
function endBeforeSpaces(text: string, end: number): number {
  const scan = { at: end };
  while (scan.at > 0 && WHITE_SPACE.test(text[scan.at - 1] ?? "")) scan.at--;
  return scan.at;
}

/** Start of the name, reference or number that ends just before `end` — `'My Sheet'!A1` and
 *  `1E-3` included, whose quote and sign are not name characters. */
function startOfNameBefore(text: string, end: number): number {
  const start = startOfOperandRun(text, end);
  if (text[start] === "!" && text[start - 1] === "'") return openingQuoteOf(text, start - 1);
  if (SIGNED_EXPONENT.test(text.slice(Math.max(0, start - SIGNED_EXPONENT_LENGTH), start))) return startOfNameBefore(text, start - 1);
  return start;
}

/** Where an error value ending at `end` starts, or -1. Only the tail an error code can fill is read. */
function errorStartIn(plain: string, end: number): number {
  const from = Math.max(0, end - LONGEST_ERROR_LENGTH);
  const start = errorStartBefore(plain.slice(from, end));
  return start === -1 ? -1 : from + start;
}

/** Where the operand of a `%` written right after `text` starts, or -1 when nothing is there. */
export function percentOperandStart(text: string): number {
  const plain = blankedLiterals(text);
  return operandStartIn(plain, plain.trimEnd().length);
}

/** Where the operand ending at `end` of the blanked formula `plain` starts, or -1 when nothing is there. */
function operandStartIn(plain: string, end: number): number {
  const last = plain[end - 1];
  // An error value is one operand, though its `#`, `/` and `!` are no name characters: `=#N/A%`.
  const error = errorStartIn(plain, end);
  if (error !== -1) return error;
  // A string literal is one operand too: `="7"%` is 0.07.
  if (last === '"') return plain.lastIndexOf('"', end - 2);
  if (last === ")") {
    const open = openingBracketOf(plain, end - 1);
    return open === -1 ? -1 : startOfNameBefore(plain, open);
  }
  return last !== undefined && OPERAND_CHAR.test(last) ? startOfNameBefore(plain, end) : -1;
}

/** Where the operand of a `%` after the blanked formula `plain` starts: while the operand found starts at a `:`, `:` binding tighter than
 *  `%`, it takes in the operand before that `:` too (`(A1):(3)%` divides `(A1):(3)`, not `:(3)`). */
function percentChainStart(plain: string): number {
  const walk = { start: operandStartIn(plain, plain.trimEnd().length) };
  while (walk.start > 0 && plain[walk.start] === ":") {
    const before = operandStartIn(plain, endBeforeSpaces(plain, walk.start));
    if (before === -1) break;
    walk.start = before;
  }
  return walk.start;
}

/** Whether the blanked text `plain` holds a `:` outside every bracket in it. */
function hasTopLevelColon(plain: string): boolean {
  const scan = { depth: 0 };
  return [...plain].some((char) => {
    if (char === "(") scan.depth++;
    if (char === ")") scan.depth--;
    return char === ":" && scan.depth === 0;
  });
}

const PERCENT_DIVISION = PERCENT_CLOSE.slice(0, -1);

/** Where the text from `start` to `end` ends without the divisions by 100 a `%` run wrote at its end. */
function endBeforeDivisions(text: string, start: number, end: number): number {
  const cut = { end };
  while (cut.end - start >= PERCENT_DIVISION.length && text.slice(0, cut.end).endsWith(PERCENT_DIVISION)) cut.end -= PERCENT_DIVISION.length;
  return cut.end;
}

/** The span of the operand a `%` run divides, from the inside of the bracket the last `%` wrote: its divisions taken
 *  off, and each bracket an earlier `%` of the run wrote around it opened, so a run kept nested is judged by its operand. */
function runOperand(text: string, plain: string, start: number, end: number): { start: number; end: number } {
  const span = { start, end: endBeforeDivisions(text, start, end) };
  while (span.end - span.start > 1 && plain[span.start] === "(" && openingBracketOf(plain, span.end - 1) === span.start) {
    const close = endBeforeDivisions(text, span.start + 1, span.end - 1);
    if (close === span.end - 1) break;
    span.start += 1;
    span.end = close;
  }
  return span;
}

/** Whether the operand starting at `start` is the whole bracket the `%` just before wrote, the operand of its run holding
 *  a `:` only inside a bracket of its own or being a whole range reference: a range chain of any other shape, a malformed
 *  one most of all, keeps one bracket per `%`, the form its answer or leftover text was read in. */
function isPercentBracket(text: string, plain: string, start: number): boolean {
  if (!text.endsWith(PERCENT_CLOSE) || openingBracketOf(plain, text.length - 1) !== start) return false;
  const operand = runOperand(text, plain, start + 1, text.length - 1);
  return !hasTopLevelColon(plain.slice(operand.start, operand.end)) || isSoleRangeReference(text.slice(operand.start, operand.end));
}

/** `text` with the operand it ends on divided by 100, or `text` and the `%` when there is none. A `%` right after one
 *  whose operand is the bracket that `%` wrote (no range) divides inside it once more, `(1/100/100)`: the nested form's arithmetic
 *  left to right, so a long run of `%` is no deeper than one. */
function withPercentApplied(text: string, followsPercent: boolean): string {
  const plain = blankedLiterals(text);
  const start = percentChainStart(plain);
  if (start === -1) return `${text}%`;
  if (followsPercent && isPercentBracket(text, plain, start)) return `${text.slice(0, -1)}${PERCENT_CLOSE}`;
  const end = text.trimEnd().length;
  return `${text.slice(0, start)}(${text.slice(start, end)}${PERCENT_CLOSE}`;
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
    if (char === "%") pieces.splice(0, pieces.length, withPercentApplied(pieces.join(""), formula[cursor.at - 1] === "%"));
    else pieces.push(formula.slice(cursor.at, end));
    cursor.at = end;
  }
  return pieces.join("");
}
