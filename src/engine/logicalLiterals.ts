/**
 * The logical literals `TRUE` and `FALSE` written in a formula, in any case, as the boolean values
 * a logical cell already renders as (`true` / `false`), so a written TRUE and a cell holding TRUE
 * read alike. A function call (`TRUE()`), a sheet name (`TRUE!A1`) and text in quotes are left.
 */

import { NAME_CHARACTER } from "./sheetReference";
import { besideArithmetic } from "./textArithmetic";

// A double-quoted literal ("" inside it, or a \ escape) or a single-quoted sheet name, each kept as written.
const QUOTED = /("(?:[^"\\]|\\.|"")*"?|'(?:[^']|'')*'?)/;
// The word alone: not part of a longer name or a reference, not a call and not a sheet prefix.
const LOGICAL_WORD = new RegExp(String.raw`(?<!${NAME_CHARACTER}|[$.!])(TRUE|FALSE)(?!${NAME_CHARACTER}|[$.]|\s*[(!])`, "giu");

export function logicalLiteralsAsBooleans(formula: string): string {
  return formula
    .split(QUOTED)
    .map((part, index) => (index % 2 === 1 ? part : part.replace(LOGICAL_WORD, (word) => word.toLowerCase())))
    .join("");
}

// A boolean written alone, perhaps in brackets: `true`, `(false)`.
const LONE_BOOLEAN = /^\(*\s*(true|false)\s*\)*$/;

/** The boolean an expression is when it is nothing but one, or null. */
export function loneBoolean(expr: string): boolean | null {
  const [, word] = expr.trim().match(LONE_BOOLEAN) ?? [];
  return word === undefined ? null : word === "true";
}

/** An expression with its booleans as the numbers arithmetic reads them (TRUE is 1), when it holds
 *  no text that could contain the words. */
export function booleansAsNumbers(expr: string): string {
  return /["']/.test(expr) ? expr : expr.replace(/\btrue\b/g, "1").replace(/\bfalse\b/g, "0");
}

// A boolean word as the evaluator writes one (a literal or a logical cell), standing alone.
const BOOLEAN_WORD = new RegExp(String.raw`(?<!${NAME_CHARACTER}|[$.!])(?:true|false)(?!${NAME_CHARACTER}|[$.(!])`, "gu");

/** `expr` with each quoted part blanked to quotes of the same length, so positions still line up. */
const withQuotesBlanked = (expr: string): string =>
  expr
    .split(QUOTED)
    .map((part, index) => (index % 2 === 1 ? '"'.repeat(part.length) : part))
    .join("");

/** `expr` with each boolean that is an operand of arithmetic (`+ - * / ^`, a sign included), perhaps
 *  in brackets holding only it, written as its number: Excel reads TRUE as 1 there, while beside `&`
 *  or a comparison it stays a logical value. */
export function booleanOperandsAsNumbers(expr: string): string {
  const blanked = withQuotesBlanked(expr);
  const operands = [...blanked.matchAll(BOOLEAN_WORD)].filter(({ index, 0: word }) => besideArithmetic(blanked, index, index + word.length));
  return operands.reduceRight(
    (rewritten, { index, 0: word }) => `${rewritten.slice(0, index)}(${word === "true" ? 1 : 0})${rewritten.slice(index + word.length)}`,
    expr,
  );
}
