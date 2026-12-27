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

/** Whether the tokens between two operands are spaces, one at least: `(A1)B1` sets two operands side by side. */
const onlySpacesBetween = (tokens: readonly FormulaToken[], end: number, start: number): boolean =>
  start > end + 1 && tokens.slice(end + 1, start).every(isSpace);

const isBlank = (token: FormulaToken): boolean => token.kind === "other" && token.text.trim() === "";

/** The index of the nearest token from `at` on, stepping by `step`, that `skips` passes over; -1 or past the end for none. */
function solidFrom(tokens: readonly FormulaToken[], at: number, step: 1 | -1, skips = isSpace): number {
  let index = at;
  // A scan in place: slicing the prefix for every run made the pass quadratic in a formula's length.
  for (let token = tokens[index]; token !== undefined && skips(token); token = tokens[index]) index += step;
  return index;
}

type IsFunctionName = (name: string) => boolean;

/** Whether the `(` at `at` only groups: no invocation's `)` right before it, and no word before it but one spaced
 *  off that names no function (`A1 (B2)`), since the evaluator reads `SUM (A1)` as a call. */
function onlyGroups(tokens: readonly FormulaToken[], at: number, isFunctionName: IsFunctionName): boolean {
  const before = tokens[solidFrom(tokens, at - 1, -1, isBlank)];
  if (isOther(tokens[at - 1], CLOSE)) return false;
  return before?.kind !== "word" || (isSpace(tokens[at - 1]) && !isFunctionName(before.text));
}

/** The pair of brackets right around `outer`, spaces aside, when it only groups; null for none. */
function groupingAround(tokens: readonly FormulaToken[], outer: [number, number], isFunctionName: IsFunctionName): [number, number] | null {
  const open = solidFrom(tokens, outer[0] - 1, -1);
  const close = solidFrom(tokens, outer[1] + 1, 1);
  const invoked = isOther(tokens[close + 1], OPEN);
  return isOther(tokens[open], OPEN) && isOther(tokens[close], CLOSE) && !invoked && onlyGroups(tokens, open, isFunctionName) ? [open, close] : null;
}

/** The operand a run stands as: the run with every pair of brackets around it, spaces aside, that only groups. */
function operandOf(tokens: readonly FormulaToken[], run: [number, number], isFunctionName: IsFunctionName): Operand {
  let outer = run;
  // A loop, not recursion: a deeply bracketed reference would otherwise exhaust the stack.
  for (let around = groupingAround(tokens, outer, isFunctionName); around !== null; around = groupingAround(tokens, outer, isFunctionName)) outer = around;
  return { outer, inner: run };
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
  tokens[solidFrom(tokens, first - 1, -1)],
  tokens[solidFrom(tokens, last + 1, 1)],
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

// Without the registry, any word before a spaced bracket is taken for a call's name, as the evaluator may read it.
const ANY_NAME_CALLS: IsFunctionName = () => true;

type Replacements = Map<number, { last: number; text: string }>;

/** The text each chain of two or more operands standing free is written as, by its first token; null to leave it. */
function chainTexts(
  tokens: readonly FormulaToken[],
  chains: readonly Operand[][],
  formulaSheet: string,
): { first: number; last: number; text: string | null }[] {
  return chains.flatMap((chain) => {
    const first = chain[0]?.outer[0];
    const last = chain.at(-1)?.outer[1];
    if (chain.length < 2 || first === undefined || last === undefined || !standsFree(tokens, first, last)) return [];
    return [{ first, last, text: chainText(tokens, chain, formulaSheet) }];
  });
}

const isGrouped = ({ outer, inner }: Operand): boolean => outer[0] !== inner[0];

/** For each token, whether it stands inside square brackets (a table's column label or a workbook's name). */
function insideSquareBrackets(tokens: readonly FormulaToken[]): boolean[] {
  let depth = 0;
  return tokens.map((token) => {
    if (isOther(token, "]")) depth = Math.max(0, depth - 1);
    const inside = depth > 0;
    if (isOther(token, "[")) depth += 1;
    return inside;
  });
}

interface ChainWritten {
  first: number;
  last: number;
  text: string;
}

/** The grouped chains to write, by span: all-area ones outside square brackets, with no workbook prefix before and no
 *  column label after. */
function groupedSpans(
  tokens: readonly FormulaToken[],
  runs: readonly [number, number][],
  formulaSheet: string,
  isFunctionName: IsFunctionName,
): ChainWritten[] {
  const bracketed = insideSquareBrackets(tokens);
  const chains = spaceChains(
    tokens,
    runs.map((run) => operandOf(tokens, run, isFunctionName)),
  ).filter((chain) => chain.some(isGrouped));
  return chainTexts(tokens, chains, formulaSheet).flatMap(({ first, last, text }) =>
    text === null || bracketed[first] || isOther(tokens[first - 1], "]") || isOther(tokens[last + 1], "[") ? [] : [{ first, last, text }],
  );
}

/** `body` (a formula without its `=`) with each intersection of written references written as its overlap. A chain
 *  with a bracketed operand replaces the bare chains inside it only where every operand writes an area; anywhere else the
 *  bare runs are chained as they stand. A bracketed chain written as its overlap is an operand in turn, so the pass is
 *  repeated until nothing changes: `(A1 A1:B2) A1` is `(A1) A1`, then `A1`. */
export function withIntersectionsWritten(body: string, formulaSheet: string, read?: readonly FormulaToken[], isFunctionName = ANY_NAME_CALLS): string {
  let written = withIntersectionsWrittenOnce(body, formulaSheet, read, isFunctionName);
  // A loop, not recursion: each pass writes a chain of two or more operands as one, so it ends, but nesting may be deep.
  for (let before = body; written !== before; written = withIntersectionsWrittenOnce(written, formulaSheet, undefined, isFunctionName)) before = written;
  return written;
}

/** One pass of `withIntersectionsWritten`: the chains standing in `body` as written. */
function withIntersectionsWrittenOnce(body: string, formulaSheet: string, read: readonly FormulaToken[] | undefined, isFunctionName: IsFunctionName): string {
  if (!body.includes(INTERSECTION_SPACE)) return body;
  const tokens = read ?? formulaTokens(body, SPREADSHEET_ERRORS);
  const runs = referenceRuns(tokens);
  const bare = chainTexts(
    tokens,
    spaceChains(
      tokens,
      runs.map((run) => ({ outer: run, inner: run })),
    ),
    formulaSheet,
  );
  const grouped = groupedSpans(tokens, runs, formulaSheet, isFunctionName);
  const covered = coveredBy(grouped);
  const replacements: Replacements = new Map(grouped.map(({ first, last, text }) => [first, { last, text }]));
  bare.forEach(({ first, last, text }) => text !== null && !covered(first) && replacements.set(first, { last, text }));
  return replacements.size === 0 ? body : withRunsReplaced(tokens, replacements);
}

/** Whether a token index falls in one of `spans`, asked in rising order: spans and questions both rise, so one pass. */
function coveredBy(spans: readonly ChainWritten[]): (at: number) => boolean {
  let next = 0;
  return (at) => {
    while (next < spans.length && (spans[next]?.last ?? at) < at) next += 1;
    const span = spans[next];
    return span !== undefined && span.first <= at;
  };
}
