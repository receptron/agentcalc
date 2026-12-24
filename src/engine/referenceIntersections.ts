/**
 * Excel's intersection operator: spaces between two written references (`A1:C3 B1:B5`, `B:B 2:2`,
 * `Sheet2!A1:C3 Sheet2!B2`) stand for the cells both cover. Each such run is written as that overlap, `#NULL!`
 * where the areas do not overlap and `#REF!` where they name different sheets; a chain intersects left to right.
 * A reference in brackets that only group (`(A1:B2) (B1:B3)`, `((A1)) B1`) is that reference, as Excel reads it.
 * Spaces anywhere else, and an operand that is not a written reference (a call, a name), are left as written.
 * Pure.
 */

import { EXCEL_COLUMNS, EXCEL_ROWS, isOnExcelGrid } from "./excelGrid";
import { formulaTokens, isOther, type FormulaToken } from "./formulaTokens";
import { isQuotedSpan } from "./rangeOperands";
import { columnToIndex, indexToColumn } from "./parser";
import { endKind, referenceRuns, withRunsReplaced, type EndKind } from "./referenceRuns";
import { sameSheetName, unquotedSheetName } from "./sheetNames";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

const NULL_ERROR = "#NULL!";
const REF_ERROR = "#REF!";
const INTERSECTION_SPACE = " ";
const CELL_PARTS = /^([A-Z]+)(\d+)$/;

const isSpace = (token: FormulaToken): boolean => isOther(token, INTERSECTION_SPACE);
const OPEN = "(";
const CLOSE = ")";

/** A reference run, `outer` taking in any brackets around it that only group, `inner` the run itself. */
interface Operand {
  outer: [number, number];
  inner: [number, number];
}

/** Rows 1-based, columns 0-based, both inclusive. */
interface Span {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** A written reference's rectangle; `sheet` as written (quotes kept), null for the formula's own sheet. */
export interface WrittenArea extends Span {
  sheet: string | null;
  kind: EndKind;
}

/** The cells one end of a range covers: a column every row, a row every column. */
function spanOfEnd(kind: EndKind, text: string): Span {
  const bare = text.replaceAll("$", "").toUpperCase();
  if (kind === "column") return { top: 1, bottom: EXCEL_ROWS, left: columnToIndex(bare), right: columnToIndex(bare) };
  if (kind === "row") return { top: Number(bare), bottom: Number(bare), left: 0, right: EXCEL_COLUMNS - 1 };
  const [, letters = "", digits = ""] = CELL_PARTS.exec(bare) ?? [];
  return { top: Number(digits), bottom: Number(digits), left: columnToIndex(letters), right: columnToIndex(letters) };
}

const bounding = (first: Span, second: Span): Span => ({
  top: Math.min(first.top, second.top),
  bottom: Math.max(first.bottom, second.bottom),
  left: Math.min(first.left, second.left),
  right: Math.max(first.right, second.right),
});

/** A run's ends between its `:`s, each one token of one kind on the grid; a lone end must be a cell. */
function endsOf(tokens: readonly FormulaToken[]): { kind: EndKind; ends: string[] } | null {
  const ends = tokens.filter((_, index) => index % 2 === 0).map((token) => token.text);
  const colonsInPlace = tokens.every((token, index) => (index % 2 === 1) === isOther(token, ":"));
  const kinds = new Set(ends.map(endKind));
  const [kind] = [...kinds];
  if (!colonsInPlace || tokens.length % 2 === 0 || kinds.size !== 1 || kind === null || kind === undefined) return null;
  if (!ends.every(isOnExcelGrid) || (kind !== "cell" && ends.length < 2)) return null;
  return { kind, ends };
}

/** The area a run of tokens writes (`A1:C3`, `Sheet2!B:B`, `'My data'!2:3`), or null for anything else, a span of
 *  sheets (`'Jan:Mar'!A1`) included: that is the 3-D pass's to write. */
export function writtenArea(tokens: readonly FormulaToken[]): WrittenArea | null {
  const [first, second] = tokens;
  if (isQuotedSpan(first)) return null;
  const named = (first?.kind === "word" || first?.kind === "sheet") && isOther(second, "!");
  const parsed = endsOf(named ? tokens.slice(2) : tokens);
  if (parsed === null) return null;
  const spans = parsed.ends.map((end) => spanOfEnd(parsed.kind, end));
  const span = spans.reduce(bounding);
  return { sheet: named && first !== undefined ? first.text : null, kind: parsed.kind, ...span };
}

/** The sheet two areas share, as written; undefined where they name different ones. A bare area is on the formula's sheet. */
function sharedSheet(first: string | null, second: string | null, formulaSheet: string): string | null | undefined {
  const named = (written: string | null): string => (written === null ? formulaSheet : unquotedSheetName(written));
  if (!sameSheetName(named(first), named(second))) return undefined;
  return first ?? second;
}

/** The overlap of two areas, `#NULL!` where they do not overlap and `#REF!` where they lie on different sheets. */
export function intersectedArea(first: WrittenArea, second: WrittenArea, formulaSheet: string): WrittenArea | string {
  const sheet = sharedSheet(first.sheet, second.sheet, formulaSheet);
  if (sheet === undefined) return REF_ERROR;
  const span = {
    top: Math.max(first.top, second.top),
    bottom: Math.min(first.bottom, second.bottom),
    left: Math.max(first.left, second.left),
    right: Math.min(first.right, second.right),
  };
  if (span.top > span.bottom || span.left > span.right) return NULL_ERROR;
  return { sheet, kind: first.kind === second.kind ? first.kind : "cell", ...span };
}

const cellText = (row: number, col: number): string => `${indexToColumn(col)}${row}`;

/** An area written as a reference: whole columns or rows as such, one cell as itself. */
export function areaText(area: WrittenArea): string {
  const prefix = area.sheet === null ? "" : `${area.sheet}!`;
  if (area.kind === "column") return `${prefix}${indexToColumn(area.left)}:${indexToColumn(area.right)}`;
  if (area.kind === "row") return `${prefix}${area.top}:${area.bottom}`;
  const [first, last] = [cellText(area.top, area.left), cellText(area.bottom, area.right)];
  return prefix + (first === last ? first : `${first}:${last}`);
}

/** Whether the tokens between two operands, never none (runs take every reference part beside them, and a group right
 *  after a `)` is invoked), are spaces only. */
const onlySpacesBetween = (tokens: readonly FormulaToken[], end: number, start: number): boolean => tokens.slice(end + 1, start).every(isSpace);

type IsFunctionName = (name: string) => boolean;

/** Whether the `(` at `at` only groups: no invocation's `)` right before it, and no word before it but one spaced
 *  off that names no function (`A1 (B2)`), since the evaluator reads `SUM (A1)` as a call. */
function onlyGroups(tokens: readonly FormulaToken[], at: number, isFunctionName: IsFunctionName): boolean {
  const before = tokens.slice(0, at).findLast((token) => !isSpace(token));
  if (isOther(tokens[at - 1], CLOSE)) return false;
  return before?.kind !== "word" || (isSpace(tokens[at - 1]) && !isFunctionName(before.text));
}

/** The operand a run stands as: the run with every pair of brackets around it, spaces aside, that only groups. */
function operandOf(tokens: readonly FormulaToken[], run: [number, number], isFunctionName: IsFunctionName, outer = run): Operand {
  const open = tokens.slice(0, outer[0]).findLastIndex((token) => !isSpace(token));
  const close = tokens.findIndex((token, index) => index > outer[1] && !isSpace(token));
  const invoked = isOther(tokens[close + 1], OPEN);
  if (!isOther(tokens[open], OPEN) || !isOther(tokens[close], CLOSE) || invoked || !onlyGroups(tokens, open, isFunctionName)) return { outer, inner: run };
  return operandOf(tokens, run, isFunctionName, [open, close]);
}

/** The operands grouped into chains, each operand after a chain's first standing only spaces after the one before. */
function spaceChains(tokens: readonly FormulaToken[], operands: readonly Operand[]): Operand[][] {
  return operands.reduce<Operand[][]>((chains, operand) => {
    const chain = chains.at(-1);
    const previous = chain?.at(-1);
    if (chain !== undefined && previous !== undefined && onlySpacesBetween(tokens, previous.outer[1], operand.outer[0])) chain.push(operand);
    else chains.push([operand]);
    return chains;
  }, []);
}

// Bind tighter than a space, spaces between allowed: a range's `:` or a sheet's `!` on either side, `@` before, spill `#` after.
const BINDS_BEFORE = [":", "!", "@"];
const BINDS_AFTER = [":", "!", "#"];

/** The nearest token before `first` and after `last` that is not a space. */
const neighboursBeyondSpaces = (tokens: readonly FormulaToken[], first: number, last: number): (FormulaToken | undefined)[] => [
  tokens.slice(0, first).findLast((token) => !isSpace(token)),
  tokens.slice(last + 1).find((token) => !isSpace(token)),
];

/** Whether a chain's ends stand free of an operator that binds tighter than the space, so the chain is the operand. */
function standsFree(tokens: readonly FormulaToken[], first: number, last: number): boolean {
  const [before, after] = neighboursBeyondSpaces(tokens, first, last);
  return !BINDS_BEFORE.some((char) => isOther(before, char)) && !BINDS_AFTER.some((char) => isOther(after, char));
}

/** What a chain of spaced runs is written as, or null to leave it: a run that writes no area, or an end bound tighter. */
function chainText(tokens: readonly FormulaToken[], chain: readonly Operand[], formulaSheet: string): string | null {
  const areas = chain.map(({ inner: [first, last] }) => writtenArea(tokens.slice(first, last + 1)));
  if (!areas.every((area): area is WrittenArea => area !== null)) return null;
  const [head, ...rest] = areas;
  if (head === undefined) return null;
  const result = rest.reduce<WrittenArea | string>((sofar, area) => (typeof sofar === "string" ? sofar : intersectedArea(sofar, area, formulaSheet)), head);
  return typeof result === "string" ? result : areaText(result);
}

/** `body` (a formula without its `=`) with each intersection of written references written as its overlap. */
export function withIntersectionsWritten(
  body: string,
  formulaSheet: string,
  read?: readonly FormulaToken[],
  isFunctionName: IsFunctionName = () => false,
): string {
  if (!body.includes(INTERSECTION_SPACE)) return body;
  const tokens = read ?? formulaTokens(body, SPREADSHEET_ERRORS);
  const replacements = new Map<number, { last: number; text: string }>();
  const operands = referenceRuns(tokens).map((run) => operandOf(tokens, run, isFunctionName));
  spaceChains(tokens, operands).forEach((chain) => {
    const first = chain[0]?.outer[0];
    const last = chain.at(-1)?.outer[1];
    if (chain.length < 2 || first === undefined || last === undefined || !standsFree(tokens, first, last)) return;
    const text = chainText(tokens, chain, formulaSheet);
    if (text !== null) replacements.set(first, { last, text });
  });
  return replacements.size === 0 ? body : withRunsReplaced(tokens, replacements);
}
