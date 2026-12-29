/**
 * IFERROR's first argument written as one cell of a missing sheet, read as the `#REF!` that cell answers, so the call
 * answers its second argument as it would over a cell holding that reference. A formula is read so only as a whole and
 * only in this shape: every IFERROR is such a call, standing as a value at the top of the formula or as an argument of
 * SUM standing so; every missing sheet it names is such a cell; it names no IF, IFS, CHOOSE, SWITCH or IFNA, whose
 * drawn decisions a `#REF!` literal keeps from being held; and it holds no `[`. Any other formula is left as written.
 * Pure.
 */

import { formulaTokens, isOther, isWhitespace, type FormulaToken } from "./formulaTokens";
import { prefixAt, referenceAt, textOf, type FormulaReference } from "./formulaReferenceSpans";
import { ANSWERS_AT } from "./heldDecisions";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

const CATCHER = "IFERROR";
const VALUE_CALL = "SUM";
const MAY_CATCH = /iferror/i;
const CAUGHT_ERROR = "#REF!";
// A `[` writes a table's column or another workbook, which this reading does not parse.
const BRACKET = "[";
const DECIDERS = new Set([...Object.keys(ANSWERS_AT), "IFNA"]);
// The operators a value stands beside; a range, intersection, percent or spill operator reads an error literal apart.
const VALUE_OPERATORS = new Set(["+", "-", "*", "/", "^", "&", "=", "<", ">"]);

interface Call {
  readonly name: number;
  readonly open: number;
  readonly close: number;
  readonly parent: number | null;
}

interface CaughtCell {
  readonly from: number;
  readonly to: number;
}

const isBlankAt = (tokens: readonly FormulaToken[], index: number): boolean => {
  const token = tokens[index];
  return token !== undefined && isWhitespace(token);
};

const solidAfter = (tokens: readonly FormulaToken[], index: number): number => {
  const at = { index: index + 1 };
  while (isBlankAt(tokens, at.index)) at.index += 1;
  return at.index;
};

const solidBefore = (tokens: readonly FormulaToken[], index: number): number => {
  const at = { index: index - 1 };
  while (isBlankAt(tokens, at.index)) at.index -= 1;
  return at.index;
};

const wordAt = (tokens: readonly FormulaToken[], index: number): string | null => {
  const token = tokens[index];
  return token?.kind === "word" ? token.text.toUpperCase() : null;
};

/** Each bracket pair of `tokens` by its `(`: the word naming it, if any, its `)` and the `(` enclosing it. */
function callsOf(tokens: readonly FormulaToken[]): Map<number, Call> | null {
  const calls = new Map<number, Call>();
  const open: { at: number; parent: number | null }[] = [];
  const unpaired = tokens.some((token, index) => {
    if (isOther(token, "(")) open.push({ at: index, parent: open.at(-1)?.at ?? null });
    if (!isOther(token, ")")) return false;
    const last = open.pop();
    if (last !== undefined) calls.set(last.at, { name: last.at - 1, open: last.at, close: index, parent: last.parent });
    return last === undefined;
  });
  return unpaired || open.length > 0 ? null : calls;
}

/** Whether the token at `index` may stand beside a value: the formula's edge, a value operator, or `separator`. */
const besideValue = (tokens: readonly FormulaToken[], index: number, separator: string): boolean => {
  const token = tokens[index];
  return token === undefined || isOther(token, separator) || isOther(token, ",") || (token.kind === "other" && VALUE_OPERATORS.has(token.text));
};

/** Whether `call` stands as a value at the formula's top, or as an argument of a SUM standing so. */
function standsAsValue(tokens: readonly FormulaToken[], calls: ReadonlyMap<number, Call>, call: Call): boolean {
  const before = besideValue(tokens, solidBefore(tokens, call.name), "(");
  const after = besideValue(tokens, solidAfter(tokens, call.close), ")");
  if (!before || !after) return false;
  if (call.parent === null) return true;
  const parent = calls.get(call.parent);
  return parent !== undefined && wordAt(tokens, parent.name) === VALUE_CALL && standsAsValue(tokens, calls, parent);
}

/** Whether `reference` is one cell on one sheet `isSheet` refuses, not a span, a range or a whole column or row. */
function isMissingCell(reference: FormulaReference, isSheet: (name: string) => boolean): boolean {
  const { start, end } = reference;
  const [sheet, ...more] = start.sheets;
  if (sheet === undefined || more.length > 0 || end !== null) return false;
  return start.atom.row !== undefined && start.atom.column !== undefined && !isSheet(sheet);
}

/** IFERROR's first argument in `call` when it is exactly one missing sheet's cell and the call stands as a value. */
function caughtCellOf(tokens: readonly FormulaToken[], calls: ReadonlyMap<number, Call>, call: Call, isSheet: (name: string) => boolean): CaughtCell | null {
  const from = solidAfter(tokens, call.open);
  const reference = referenceAt(tokens, from);
  if (reference === null || !isMissingCell(reference, isSheet)) return null;
  const to = from + reference.length;
  return isOther(tokens[solidAfter(tokens, to - 1)], ",") && standsAsValue(tokens, calls, call) ? { from, to } : null;
}

/** Whether a sheet prefix at `index`, outside every caught cell, names a sheet `isSheet` refuses. */
const namesMissingApart = (tokens: readonly FormulaToken[], index: number, caught: readonly CaughtCell[], isSheet: (name: string) => boolean): boolean => {
  if (caught.some(({ from, to }) => index >= from && index < to)) return false;
  return prefixAt(tokens, index)?.sheets.some((name) => !isSheet(name)) ?? false;
};

/** The caught cells of `tokens` when the formula is read whole in the permitted shape; null otherwise. */
function caughtCellsIn(tokens: readonly FormulaToken[], isSheet: (name: string) => boolean): CaughtCell[] | null {
  const calls = callsOf(tokens);
  if (calls === null) return null;
  const words = tokens.flatMap((token, index) => (token.kind === "word" ? [index] : []));
  if (words.some((index) => DECIDERS.has(wordAt(tokens, index) ?? ""))) return null;
  const catchers = words.filter((index) => wordAt(tokens, index) === CATCHER);
  const caught = catchers.map((index) => {
    const call = calls.get(index + 1);
    return call === undefined ? null : caughtCellOf(tokens, calls, call, isSheet);
  });
  const cells = caught.filter((cell) => cell !== null);
  if (cells.length === 0 || cells.length < caught.length) return null;
  return tokens.some((_, index) => namesMissingApart(tokens, index, cells, isSheet)) ? null : cells;
}

/** `formula` with each caught missing sheet's cell read as `#REF!` when it is in the permitted shape; else as written. */
export function withCaughtMissingCellsAsErrors(formula: string, isSheet: (name: string) => boolean): string {
  if (!MAY_CATCH.test(formula) || formula.includes(BRACKET)) return formula;
  const tokens = formulaTokens(formula, SPREADSHEET_ERRORS);
  const cells = caughtCellsIn(tokens, isSheet);
  if (cells === null) return formula;
  const pieces: string[] = [];
  const cursor = { at: 0 };
  cells.forEach(({ from, to }) => {
    pieces.push(textOf(tokens, cursor.at, from), CAUGHT_ERROR);
    cursor.at = to;
  });
  pieces.push(textOf(tokens, cursor.at, tokens.length));
  return pieces.join("");
}
