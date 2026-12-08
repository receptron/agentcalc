/**
 * A formula with each of its references rewritten by a rule, the rest kept as written: the walk the
 * insert/delete shift and the copy shift share, and how they write a reference back. Pure.
 */

import { formulaTokens, isOther, type FormulaToken } from "./formulaTokens";
import { referenceAt, textOf, type AxisPart, type FormulaReference, type ReferenceEnd } from "./formulaReferenceSpans";
import { indexToColumn } from "./parser";

const dollar = (part: AxisPart): string => (part.absolute ? "$" : "");

/** An end written back: its prefix as written, then the column in capitals and the row. */
export function endText(end: ReferenceEnd): string {
  const column = end.atom.column === undefined ? "" : `${dollar(end.atom.column)}${indexToColumn(end.atom.column.index - 1)}`;
  const row = end.atom.row === undefined ? "" : `${dollar(end.atom.row)}${end.atom.row.index}`;
  return `${end.prefix}${column}${row}`;
}

/** The reference as Excel writes one whose cells are gone: `#REF!` after its sheet prefix. */
export const lostReferenceText = (reference: FormulaReference): string => `${reference.start.prefix || (reference.end?.prefix ?? "")}#REF!`;

const BRACKET_DEPTH: Readonly<Record<string, number>> = { "[": 1, "]": -1 };

/** The index just past the `]` closing the `[` at `index`, nested brackets counted; the end when none closes. */
function closingBracket(tokens: readonly FormulaToken[], index: number): number {
  let depth = 0;
  for (let at = index; at < tokens.length; at += 1) {
    const token = tokens[at];
    depth += token?.kind === "other" ? (BRACKET_DEPTH[token.text] ?? 0) : 0;
    if (depth === 0) return at + 1;
  }
  return tokens.length;
}

/** The index past a bracketed run and the reference it qualifies (`[1]Data!A1` is a cell of another workbook). */
function pastBrackets(tokens: readonly FormulaToken[], index: number): number {
  const close = closingBracket(tokens, index);
  return close + (referenceAt(tokens, close)?.length ?? 0);
}

/** `formula` with each reference written as `rewrite` answers, or as written where it answers null. Text in
 *  square brackets (a table's column, `Table1[A1]`) and what a bracket qualifies (another workbook's `[1]Data!A1`) are left alone. */
export function withReferencesRewritten(formula: string, rewrite: (reference: FormulaReference) => string | null): string {
  const tokens = formulaTokens(formula);
  const out: string[] = [];
  let index = 0;
  while (index < tokens.length) {
    const reference = referenceAt(tokens, index);
    const next = isOther(tokens[index], "[") ? pastBrackets(tokens, index) : index + (reference?.length ?? 1);
    const rewritten = reference === null ? null : rewrite(reference);
    out.push(rewritten ?? textOf(tokens, index, next));
    index = next;
  }
  return out.join("");
}
