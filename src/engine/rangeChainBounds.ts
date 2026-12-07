/**
 * A chain of range operators over references (`A1:C3:E5`, `A:C:E:G`, `A:C:E1`) written as its bounding rectangle:
 * Excel's `:` is read left to right and joins two references into the smallest rectangle holding both. A whole
 * column or row spans its whole axis, so a chain holding one stays a whole reference (`A:C:E1` is `A:E`, `A:C:1:3`
 * the whole grid). The parts group as Excel's areas, two ends of one kind or a lone cell. Only the geometry is decided
 * here: a chain naming no sheet is bounded, as is one with every part on the one sheet rangeOperandBrackets.ts wrote
 * it on (`Sheet2!A1:Sheet2!B2:Sheet2!C3`); which sheet a chain is on, and when it is #VALUE!, is rangeOperands.ts's
 * to say. Pure.
 */

import { formulaTokens, isOther, type FormulaToken } from "./formulaTokens";
import { endKind, referenceRuns, withRunsReplaced, type EndKind } from "./referenceRuns";
import { sameSheetName, unquotedSheetName } from "./sheetNames";
import { columnToIndex, indexToColumn } from "./parser";
import { EXCEL_COLUMNS, EXCEL_ROWS, isOnExcelGrid } from "./excelGrid";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

// Two `:` at least: one joins a plain range's two ends, the next starts a chain.
const SHORTEST_CHAIN_PARTS = 3;
// A quoted sheet name may hold a space (`'My S'!A1:'My S'!B2:'My S'!C3`).
const MAYBE_CHAIN = /:[^:,;()]*:/;
const NAME_BINDERS = new Set(["LET", "LAMBDA"]);
const CELL = /^\$?([A-Za-z]+)\$?(\d+)$/;

export interface ChainPart {
  sheet: string | null;
  end: FormulaToken;
}

/** A rectangle of cells, rows and columns 0-based and inclusive. */
interface Rectangle {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

/** One `:`-separated part: a lone end, or a sheet's name, `!` and an end; null for anything else. */
function chainPart(tokens: readonly FormulaToken[]): ChainPart | null {
  const [first, bang, end] = tokens;
  if (tokens.length === 1 && first !== undefined) return { sheet: null, end: first };
  const named = first?.kind === "word" || first?.kind === "sheet";
  return tokens.length === 3 && named && isOther(bang, "!") && end !== undefined ? { sheet: first.text, end } : null;
}

/** A run's parts between its `:`s; null when one is not a part. */
export function partsOf(run: readonly FormulaToken[]): ChainPart[] | null {
  const colons = run.flatMap((token, index) => (isOther(token, ":") ? [index] : []));
  const groups = [-1, ...colons].map((colon, index) => run.slice(colon + 1, colons[index] ?? run.length));
  const parts = groups.map(chainPart);
  return parts.every((part): part is ChainPart => part !== null) ? parts : null;
}

/** The rectangle one end covers: a cell itself, a column every row of it, a row every column of it. */
function rectangleOf(text: string, kind: EndKind): Rectangle {
  const plain = text.replaceAll("$", "").toUpperCase();
  if (kind === "column") return { top: 0, bottom: EXCEL_ROWS - 1, left: columnToIndex(plain), right: columnToIndex(plain) };
  if (kind === "row") return { top: Number(plain) - 1, bottom: Number(plain) - 1, left: 0, right: EXCEL_COLUMNS - 1 };
  const [, letters = "A", digits = "1"] = CELL.exec(plain) ?? [];
  const row = Number(digits) - 1;
  return { top: row, bottom: row, left: columnToIndex(letters), right: columnToIndex(letters) };
}

const joined = (one: Rectangle, other: Rectangle): Rectangle => ({
  top: Math.min(one.top, other.top),
  left: Math.min(one.left, other.left),
  bottom: Math.max(one.bottom, other.bottom),
  right: Math.max(one.right, other.right),
});

/** The rectangle written as a reference: a whole column or row where a part was one, else two cells. */
function writtenRectangle({ top, left, bottom, right }: Rectangle, holdsWholeLine: boolean): string {
  if (!holdsWholeLine) return `${indexToColumn(left)}${top + 1}:${indexToColumn(right)}${bottom + 1}`;
  const spansRows = top === 0 && bottom === EXCEL_ROWS - 1;
  return spansRows ? `${indexToColumn(left)}:${indexToColumn(right)}` : `${top + 1}:${bottom + 1}`;
}

/** Whether the kinds from `at` on group as areas: a lone cell, or two columns or two rows. */
function restGroupsAsAreas(kinds: readonly EndKind[], at: number): boolean {
  if (at >= kinds.length) return true;
  if (kinds[at] === "cell") return restGroupsAsAreas(kinds, at + 1);
  return kinds[at + 1] === kinds[at] && restGroupsAsAreas(kinds, at + 2);
}

/** The ends' kinds when every end is a cell, column or row on the grid and they group as areas, the first of two
 *  ends of one kind (`A1:B:C` is left as written); null otherwise. */
function areaKinds(parts: readonly ChainPart[]): EndKind[] | null {
  const kinds = parts.map((part) => (isOnExcelGrid(part.end.text) ? endKind(part.end.text) : null));
  if (!kinds.every((kind): kind is EndKind => kind !== null)) return null;
  return kinds[0] === kinds[1] && restGroupsAsAreas(kinds, 2) ? kinds : null;
}

/** The bounding rectangle of the parts, after `prefix` (`Sheet2!` or ""); null when they are no chain of areas. */
function boundingReference(parts: readonly ChainPart[], prefix: string): string | null {
  const kinds = areaKinds(parts);
  if (kinds === null) return null;
  const rectangle = parts.map((part, index) => rectangleOf(part.end.text, kinds[index] ?? "cell")).reduce(joined);
  return (
    prefix +
    writtenRectangle(
      rectangle,
      kinds.some((kind) => kind !== "cell"),
    )
  );
}

/** The sheet written before every part (`Sheet2!` of `Sheet2!A1:Sheet2!B2:Sheet2!C3`), "" for none; null when
 *  some parts name a sheet and others none or another, a chain left as written. */
function prefixOf(parts: readonly ChainPart[]): string | null {
  const [first] = parts;
  if (first === undefined || parts.every((part) => part.sheet === null)) return "";
  const sheet = first.sheet;
  if (sheet === null || !parts.every((part) => part.sheet !== null && sameSheetName(unquotedSheetName(part.sheet), unquotedSheetName(sheet)))) return null;
  return `${sheet}!`;
}

/** What one reference run is written as, or null to leave it. */
function boundedChain(run: readonly FormulaToken[]): string | null {
  const parts = partsOf(run);
  if (parts === null || parts.length < SHORTEST_CHAIN_PARTS) return null;
  const prefix = prefixOf(parts);
  return prefix === null ? null : boundingReference(parts, prefix);
}

/** Whether the formula binds names (LET, LAMBDA): there a short name could read as a column. */
export const bindsNames = (tokens: readonly FormulaToken[]): boolean =>
  tokens.some((token, index) => token.kind === "word" && NAME_BINDERS.has(token.text.toUpperCase()) && isOther(tokens[index + 1], "("));

/** Whether a run holds a column end, which may be a name the formula binds. */
const holdsWord = (run: readonly FormulaToken[]): boolean => run.some((token) => token.kind === "word" && endKind(token.text) === "column");

/** `body` (a formula without its `=`) with each chain of three or more references on one sheet written as its
 *  bounding rectangle. */
export function withRangeChainsBounded(body: string, read?: readonly FormulaToken[]): string {
  if (!MAYBE_CHAIN.test(body)) return body;
  const tokens = read ?? formulaTokens(body, SPREADSHEET_ERRORS);
  const guardsWords = bindsNames(tokens);
  const replacements = new Map<number, { last: number; text: string }>();
  referenceRuns(tokens).forEach(([first, last]) => {
    const run = tokens.slice(first, last + 1);
    const text = guardsWords && holdsWord(run) ? null : boundedChain(run);
    if (text !== null) replacements.set(first, { last, text });
  });
  return replacements.size === 0 ? body : withRunsReplaced(tokens, replacements);
}
