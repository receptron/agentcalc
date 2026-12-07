/**
 * A chain of range operators over references (`A1:C3:E5`, `A:C:E:G`, `A:C:E1`) written as its bounding rectangle:
 * Excel's `:` is read left to right and joins two references into the smallest rectangle holding both. A whole
 * column or row spans its whole axis, so a chain holding one stays a whole reference (`A:C:E1` is `A:E`, `A:C:1:3`
 * the whole grid). The parts group as Excel's areas, two ends of one kind or a lone cell, and a sheet named on the
 * first part belongs to its area only: the rest are on the formula's own sheet, so a chain over two sheets
 * (`Sheet2!A:A:B2` on Sheet1) is `#VALUE!`, as is a span of sheets continued by `:` (`Sheet2:Sheet3!A1:B2:C3`). A
 * chain naming a sheet after its first part is on that sheet (rangeChainSheets.ts). Pure.
 */

import { formulaTokens, isOther, type FormulaToken } from "./formulaTokens";
import { endKind, referenceRuns, withRunsReplaced, type EndKind } from "./referenceRuns";
import { chainOnOneSheet, partsOf, unquoted, type ChainPart } from "./rangeChainSheets";
import { sameSheetName } from "./sheetNames";
import { columnToIndex, indexToColumn } from "./parser";
import { EXCEL_COLUMNS, EXCEL_ROWS, isOnExcelGrid } from "./excelGrid";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

const VALUE_ERROR = "#VALUE!";
// Two `:` at least: one joins a plain range's two ends, the next starts a chain.
const SHORTEST_CHAIN_PARTS = 3;
// A span of sheets and one area: `Sheet2`, `Sheet3!A1`, `B2`.
const MOST_SPAN_PARTS = 3;
const MAYBE_CHAIN = /:[^:,;()\s]*:/;
const NAME_BINDERS = new Set(["LET", "LAMBDA"]);
const CELL = /^\$?([A-Za-z]+)\$?(\d+)$/;

/** The sheets a chain may name: the formula's own (null when unknown), and whether a word names a sheet. */
export interface ChainSheets {
  own: string | null;
  isSheetName: (name: string) => boolean;
}

/** A rectangle of cells, rows and columns 0-based and inclusive. */
interface Rectangle {
  top: number;
  left: number;
  bottom: number;
  right: number;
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

/** A chain naming a sheet after its first part: on that sheet, as rangeChainSheets.ts writes it, then bounded. */
function boundedOnNamedSheet(parts: readonly ChainPart[], isSheetName: (name: string) => boolean): string | null {
  const written = chainOnOneSheet(parts, isSheetName);
  if (written === null || written.startsWith("#")) return written;
  const sheet = written.slice(0, written.lastIndexOf("!"));
  return boundingReference(parts, `${sheet}!`) ?? written;
}

/** A chain naming a sheet on its first part at most: on the formula's own sheet, `#VALUE!` for another sheet. */
function boundedOnFirstSheet(parts: readonly ChainPart[], own: string | null): string | null {
  const sheet = parts[0]?.sheet ?? null;
  if (sheet === null) return boundingReference(parts, "");
  if (own === null || areaKinds(parts) === null) return null;
  return sameSheetName(unquoted(sheet), own) ? boundingReference(parts, `${sheet}!`) : VALUE_ERROR;
}

/** Whether the parts start with a span of sheets (`Sheet2:Sheet3!A1`). */
const startsWithSheetSpan = (parts: readonly ChainPart[], isSheetName: (name: string) => boolean): boolean =>
  parts[0]?.sheet === null && parts[1]?.sheet !== null && isSheetName(parts[0]?.end.text ?? "");

/** What one reference run is written as, or null to leave it. */
function boundedChain(run: readonly FormulaToken[], sheets: ChainSheets): string | null {
  const parts = partsOf(run);
  if (parts === null || parts.length < SHORTEST_CHAIN_PARTS) return null;
  if (startsWithSheetSpan(parts, sheets.isSheetName)) return parts.length > MOST_SPAN_PARTS ? VALUE_ERROR : null;
  if (parts.slice(1).some((part) => part.sheet !== null)) return boundedOnNamedSheet(parts, sheets.isSheetName);
  return boundedOnFirstSheet(parts, sheets.own);
}

/** Whether the formula binds names (LET, LAMBDA): there a short name could read as a column. */
export const bindsNames = (tokens: readonly FormulaToken[]): boolean =>
  tokens.some((token, index) => token.kind === "word" && NAME_BINDERS.has(token.text.toUpperCase()) && isOther(tokens[index + 1], "("));

/** Whether a run holds a column end, which may be a name the formula binds. */
const holdsWord = (run: readonly FormulaToken[]): boolean => run.some((token) => token.kind === "word" && endKind(token.text) === "column");

/** `body` (a formula without its `=`) with each chain of three or more references written as its bounding
 *  rectangle, or the error it is. */
export function withRangeChainsBounded(body: string, sheets: ChainSheets, read?: readonly FormulaToken[]): string {
  if (!MAYBE_CHAIN.test(body)) return body;
  const tokens = read ?? formulaTokens(body, SPREADSHEET_ERRORS);
  const guardsWords = bindsNames(tokens);
  const replacements = new Map<number, { last: number; text: string }>();
  referenceRuns(tokens).forEach(([first, last]) => {
    const run = tokens.slice(first, last + 1);
    const text = guardsWords && holdsWord(run) ? null : boundedChain(run, sheets);
    if (text !== null) replacements.set(first, { last, text });
  });
  return replacements.size === 0 ? body : withRunsReplaced(tokens, replacements);
}
