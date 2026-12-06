/**
 * Text as an operand of arithmetic, read as Excel reads it: text that is a number is that number
 * (`="3"+1` is 4), and any other text makes the expression #VALUE! (`="a"+1`). In JavaScript `+`
 * would join the text and `*` would give NaN, so `("a"&1)+1` came out "a11" and `0*("a"&1)`
 * #DIV/0!. Text beside `&` or a comparison is left alone: joining and comparing take text.
 */

import { VALUE_ERROR, type SpreadsheetError } from "./spreadsheet-errors";

const ARITHMETIC_OPERATORS = "+-*/^";

/** Where the double-quoted literal opening at `start` ends (just past its closing quote), `\`
 *  escapes honoured; the end of the text when it never closes. */
function endOfLiteral(expr: string, start: number): number {
  // UTF-16 units, as every index here is: an emoji in the text must not shift the spans.
  const close = expr
    .slice(start + 1)
    .split("")
    .findIndex((char, offset, chars) => char === '"' && !isEscaped(chars, offset));
  return close === -1 ? expr.length : start + 1 + close + 1;
}

/** Whether the character at `offset` follows an odd run of backslashes. */
function isEscaped(chars: readonly string[], offset: number): boolean {
  const run = chars
    .slice(0, offset)
    .toReversed()
    .findIndex((char) => char !== "\\");
  const backslashes = run === -1 ? offset : run;
  return backslashes % 2 === 1;
}

/** The double-quoted literals of `expr`, as spans. */
function literalSpans(expr: string): { start: number; end: number }[] {
  const spans: { start: number; end: number }[] = [];
  const scan = { index: 0 };
  while (scan.index < expr.length) {
    if (expr[scan.index] === '"') {
      const end = endOfLiteral(expr, scan.index);
      spans.push({ start: scan.index, end });
      scan.index = end;
    } else scan.index += 1;
  }
  return spans;
}

const isArithmetic = (char: string | undefined): boolean => char !== undefined && ARITHMETIC_OPERATORS.includes(char);

interface ArithmeticLiteral {
  start: number;
  end: number;
  number: number | null;
}

/** How a literal's text is read as a number: null for text that is not one. */
export type TextNumberReader = (text: string) => number | null;

/** The span of the literal at `start`–`end` widened over brackets that hold nothing else, as `("a")`
 *  does once a bracketed reference is replaced by its text: those brackets stand where the literal does. */
function bracketedSpan(expr: string, start: number, end: number): { start: number; end: number } {
  const before = expr.slice(0, start).trimEnd();
  const after = expr.slice(end).trimStart();
  if (!before.endsWith("(") || !after.startsWith(")")) return { start, end };
  return bracketedSpan(expr, before.length - 1, expr.length - after.length + 1);
}

/** Whether the literal at `start`–`end`, or the brackets around only it, stand beside an arithmetic operator. */
export function besideArithmetic(expr: string, start: number, end: number): boolean {
  const span = bracketedSpan(expr, start, end);
  return isArithmetic(expr.slice(0, span.start).trimEnd().at(-1)) || isArithmetic(expr.slice(span.end).trimStart()[0]);
}

/** The literals of `expr` that stand beside an arithmetic operator, each with its number (null for
 *  text that is not one). */
function arithmeticLiterals(expr: string, readNumber: TextNumberReader): ArithmeticLiteral[] {
  return literalSpans(expr)
    .filter(({ start, end }) => besideArithmetic(expr, start, end))
    .map(({ start, end }) => ({ start, end, number: readNumber(expr.slice(start + 1, end - 1).replace(/\\(.)/g, "$1")) }));
}

/** Where the first literal beside an arithmetic operator that is not a number starts, or -1. */
export const nonNumericTextAt = (expr: string, readNumber: TextNumberReader): number =>
  arithmeticLiterals(expr, readNumber).find(({ number }) => number === null)?.start ?? -1;

/**
 * `expr` with each literal that stands beside an arithmetic operator replaced by its number, or
 * #VALUE! when one of them is not a number. Every other literal is kept as written.
 */
export function textOperandsAsNumbers(expr: string, readNumber: TextNumberReader): string | SpreadsheetError {
  const literals = arithmeticLiterals(expr, readNumber);
  if (literals.some(({ number }) => number === null)) return VALUE_ERROR;
  const pieces = literals.reduce<{ text: string[]; at: number }>(
    ({ text, at }, { start, end, number }) => ({ text: [...text, expr.slice(at, start), `(${number})`], at: end }),
    { text: [], at: 0 },
  );
  return [...pieces.text, expr.slice(pieces.at)].join("");
}
