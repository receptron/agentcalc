/**
 * The runs of a formula's tokens that write one reference: sheet names, cells, columns, rows and error
 * literals joined by `:` and `!` (`A1:B2`, `Sheet2!A1:B2:Sheet2!C3`), a call's name left out. Pure.
 */

import { isOther, type FormulaToken } from "./formulaTokens";

const CELL_SHAPE = /^\$?[A-Za-z]+\$?\d+$/;
const COLUMN_SHAPE = /^\$?[A-Za-z]+$/;
const ROW_SHAPE = /^\$?\d+$/;
const LOGICAL = /^(?:TRUE|FALSE)$/i;

export type EndKind = "cell" | "column" | "row";

/** What a range end written as `text` is (`B2`, `B`, `2`, each perhaps with `$`); null for TRUE, FALSE or anything else. */
export function endKind(text: string): EndKind | null {
  if (LOGICAL.test(text)) return null;
  if (CELL_SHAPE.test(text)) return "cell";
  if (COLUMN_SHAPE.test(text)) return "column";
  return ROW_SHAPE.test(text) ? "row" : null;
}

/** Whether a token belongs to a written reference: a sheet's name, a cell, column or row, `:` or `!`; not a call's name. */
function isReferencePart(token: FormulaToken, next: FormulaToken | undefined): boolean {
  if (token.kind === "word") return !isOther(next, "(");
  return token.kind === "number" || token.kind === "sheet" || token.kind === "error" || isOther(token, ":") || isOther(token, "!");
}

/** A run of tokens as [first, last] indices, narrowed past any `:` at either end; null when nothing is left. */
function withoutEndColons(tokens: readonly FormulaToken[], [first, last]: [number, number]): [number, number] | null {
  const run = tokens.slice(first, last + 1);
  const start = run.findIndex((token) => !isOther(token, ":"));
  const end = run.findLastIndex((token) => !isOther(token, ":"));
  return start === -1 ? null : [first + start, first + end];
}

/** Each run of reference parts as [first, last] token indices, without a `:` at either end. */
export function referenceRuns(tokens: readonly FormulaToken[]): [number, number][] {
  const runs: [number, number][] = [];
  tokens.forEach((token, index) => {
    if (!isReferencePart(token, tokens[index + 1])) return;
    const run = runs[runs.length - 1];
    if (run !== undefined && run[1] === index - 1) run[1] = index;
    else runs.push([index, index]);
  });
  return runs.map((run) => withoutEndColons(tokens, run)).filter((run): run is [number, number] => run !== null);
}

/** The tokens joined back into text, each run in `replacements` (keyed by its first index) written as its text. */
export function withRunsReplaced(tokens: readonly FormulaToken[], replacements: ReadonlyMap<number, { last: number; text: string }>): string {
  const pieces: string[] = [];
  const cursor = { at: 0 };
  [...replacements.entries()]
    .toSorted(([left], [right]) => left - right)
    .forEach(([first, { last, text }]) => {
      pieces.push(...tokens.slice(cursor.at, first).map((token) => token.text), text);
      cursor.at = last + 1;
    });
  pieces.push(...tokens.slice(cursor.at).map((token) => token.text));
  return pieces.join("");
}
