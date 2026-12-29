/**
 * A computed OFFSET call (`OFFSET(IF(TRUE,A3),0,0)`) read as a tree of the few forms computedOffsetRule.ts judges:
 * calls, cells, ranges of two cells, bracketed groups, written numbers and logicals, and one comparison of two of them.
 * Read from the evaluator's own tokens (evaluatorFormTokens.ts); any token outside those forms (a space, a sheet, a name,
 * text, an error, an array, arithmetic) leaves no tree, so the call is read as written. Pure.
 */

import { evaluatorFormTokens } from "./evaluatorFormTokens";
import { isOnExcelGrid } from "./excelGrid";
import type { FormulaToken } from "./formulaTokens";

/** One form in the tree. */
export type OffsetNode =
  | { readonly kind: "call"; readonly name: string; readonly args: readonly OffsetNode[] }
  | { readonly kind: "group"; readonly members: readonly OffsetNode[] }
  | { readonly kind: "comparison"; readonly sides: readonly OffsetNode[] }
  | { readonly kind: "cell" | "range" | "value" };

interface Reader {
  readonly tokens: readonly FormulaToken[];
  at: number;
  depth: number;
}

const CELL = /^\$?[A-Z]{1,3}\$?\d+$/i;
// A call or logical spelled in ASCII, so no other script's letter folds into a permitted name when upper-cased.
const ASCII_WORD = /^[A-Za-z_][A-Za-z0-9_.]*$/;
// Excel's limit on nested calls; past it no tree is read, so deep text cannot exhaust the stack.
const NESTING_LIMIT = 64;
const LOGICALS: ReadonlySet<string> = new Set(["TRUE", "FALSE"]);
// A call's name with its `(`, a `:` with the cell after it, or a two-character comparison.
const TOKEN_PAIR = 2;
const COMPARISONS: ReadonlySet<string> = new Set(["<", ">", "=", "<=", ">=", "<>"]);

const peek = (reader: Reader, ahead = 0): FormulaToken | undefined => reader.tokens[reader.at + ahead];
const isOtherAt = (reader: Reader, text: string, ahead = 0): boolean => peek(reader, ahead)?.kind === "other" && peek(reader, ahead)?.text === text;
const isCellWord = (token: FormulaToken | undefined): boolean => token?.kind === "word" && CELL.test(token.text) && isOnExcelGrid(token.text);

/** Consumes the `other` token `text`, or answers false. */
function take(reader: Reader, text: string): boolean {
  if (!isOtherAt(reader, text)) return false;
  reader.at += 1;
  return true;
}

/** `node`, the reader moved past the one token it is. */
function stepped(reader: Reader, node: OffsetNode): OffsetNode {
  reader.at += 1;
  return node;
}

/** Expressions separated by commas up to the `)` closing them, which is consumed; null where any is none. */
function listUntilClose(reader: Reader): OffsetNode[] | null {
  if (reader.depth >= NESTING_LIMIT) return null;
  reader.depth += 1;
  const items: OffsetNode[] = [];
  do {
    const item = expressionOf(reader);
    if (item === null) return null;
    items.push(item);
  } while (take(reader, ","));
  reader.depth -= 1;
  return take(reader, ")") ? items : null;
}

/** A cell, or a range of two cells, at the reader. */
function cellOrRange(reader: Reader): OffsetNode | null {
  reader.at += 1;
  if (!isOtherAt(reader, ":")) return { kind: "cell" };
  if (!isCellWord(peek(reader, 1))) return null;
  reader.at += TOKEN_PAIR;
  return { kind: "range" };
}

/** A word at the reader: a call opening its bracket straight after it or a logical, each spelled in ASCII, or a cell or
 *  range. */
function wordOf(reader: Reader): OffsetNode | null {
  const written = peek(reader)?.text ?? "";
  if (isCellWord(peek(reader))) return cellOrRange(reader);
  if (!ASCII_WORD.test(written)) return null;
  if (isOtherAt(reader, "(", 1)) {
    reader.at += TOKEN_PAIR;
    const args = listUntilClose(reader);
    return args === null ? null : { kind: "call", name: written.toUpperCase(), args };
  }
  return LOGICALS.has(written.toUpperCase()) ? stepped(reader, { kind: "value" }) : null;
}

/** One operand at the reader: a bracketed group, a number, or a word. */
function operandOf(reader: Reader): OffsetNode | null {
  const token = peek(reader);
  if (take(reader, "(")) {
    const members = listUntilClose(reader);
    return members === null ? null : { kind: "group", members };
  }
  if (token?.kind === "number") return stepped(reader, { kind: "value" });
  return token?.kind === "word" ? wordOf(reader) : null;
}

/** Whether a comparison operator stands at the reader, consuming it. */
function tookComparison(reader: Reader): boolean {
  const [first, second] = [peek(reader), peek(reader, 1)];
  if (first?.kind !== "other" || !COMPARISONS.has(first.text)) return false;
  const pair = second?.kind === "other" ? first.text + second.text : "";
  reader.at += COMPARISONS.has(pair) ? TOKEN_PAIR : 1;
  return true;
}

/** An operand, or one comparison of two operands. */
function expressionOf(reader: Reader): OffsetNode | null {
  const left = operandOf(reader);
  if (left === null || !tookComparison(reader)) return left;
  const right = operandOf(reader);
  return right === null ? null : { kind: "comparison", sides: [left, right] };
}

/** `text` read whole as one tree, or null where any of it is none of the forms. */
export function offsetTree(text: string): OffsetNode | null {
  const reader: Reader = { tokens: evaluatorFormTokens(text), at: 0, depth: 0 };
  const tree = expressionOf(reader);
  return tree !== null && reader.at === reader.tokens.length ? tree : null;
}
