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

// Without the registry, any word before a spaced bracket is taken for a call's name, as the evaluator may read it.
const ANY_NAME_CALLS: IsFunctionName = () => true;

type Replacements = Map<number, { last: number; text: string }>;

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

/** What an operand stands for: an area, the error its chain came to, or null where it writes no area. */
type OperandValue = WrittenArea | string | null;

/** An operand of a chain: a reference run, or a pair of brackets that only group around one chain. */
interface ChainItem {
  first: number;
  last: number;
  value: OperandValue;
  grouped: boolean;
}

/** A chain's operands intersected left to right, the first error answering; null where any writes no area. */
function chainValue(items: readonly ChainItem[], formulaSheet: string): OperandValue {
  const values = items.map((item) => item.value);
  const [head, ...rest] = values;
  if (head === undefined || values.includes(null)) return null;
  const meet = (sofar: OperandValue, value: OperandValue): OperandValue =>
    typeof sofar === "string" || sofar === null ? sofar : typeof value === "string" || value === null ? value : intersectedArea(sofar, value, formulaSheet);
  return rest.reduce(meet, head);
}

/** What the pass reads of a formula: its tokens, where each run and each bracket pair ends, and the pairs found to stand
 *  as one operand so far, by their `(`. */
interface Reading {
  tokens: readonly FormulaToken[];
  runEnds: ReadonlyMap<number, number>;
  pairEnds: ReadonlyMap<number, number>;
  groups: Map<number, ChainItem>;
  formulaSheet: string;
  isFunctionName: IsFunctionName;
}

/** Each `(` with its `)`, in the order the `)`s stand, so a pair comes before any pair around it. */
function bracketPairs(tokens: readonly FormulaToken[]): [number, number][] {
  const opened: number[] = [];
  const pairs: [number, number][] = [];
  tokens.forEach((token, index) => {
    if (isOther(token, OPEN)) opened.push(index);
    const open = isOther(token, CLOSE) ? opened.pop() : undefined;
    if (open !== undefined) pairs.push([open, index]);
  });
  return pairs;
}

/** The operand starting at `index`: a reference run, or a pair of brackets standing as one; null for anything else. */
function itemAt(reading: Reading, index: number): ChainItem | null {
  const last = reading.runEnds.get(index);
  if (last === undefined) return reading.groups.get(index) ?? null;
  return { first: index, last, value: writtenArea(reading.tokens.slice(index, last + 1)), grouped: false };
}

/** `item` added to the last chain where only spaces stand between them, or as a chain of its own. */
function joined(tokens: readonly FormulaToken[], chains: ChainItem[][], item: ChainItem): void {
  const chain = chains.at(-1);
  const previous = chain?.at(-1);
  if (chain !== undefined && previous !== undefined && onlySpacesBetween(tokens, previous.last, item.first)) chain.push(item);
  else chains.push([item]);
}

/** The chains of operands standing from `start` to `end` at one depth of brackets, a pair inside taken whole, and
 *  whether they are one chain with nothing else but spaces beside it. */
function levelChains(reading: Reading, start: number, end: number): { chains: ChainItem[][]; whole: boolean } {
  const chains: ChainItem[][] = [];
  const scan = { at: start, others: false };
  // A scan in place, a pair inside skipped whole: each token is read once at its own depth.
  while (scan.at <= end) {
    const token = reading.tokens[scan.at];
    const item = token === undefined || isSpace(token) ? null : itemAt(reading, scan.at);
    if (item !== null) joined(reading.tokens, chains, item);
    else if (token !== undefined && !isSpace(token)) chains.push([]);
    scan.others ||= item === null && token !== undefined && !isSpace(token);
    scan.at = item?.last ?? reading.pairEnds.get(scan.at) ?? scan.at;
    scan.at += 1;
  }
  const found = chains.filter((chain) => chain.length > 0);
  return { chains: found, whole: !scan.others && found.length === 1 };
}

/** Whether the pair `open`..`close` only groups: its `(` reads as no call and no call follows its `)`. */
const standsAsGroup = (reading: Reading, open: number, close: number): boolean =>
  onlyGroups(reading.tokens, open, reading.isFunctionName) && !isOther(reading.tokens[close + 1], OPEN);

/** Every chain inside the pairs of brackets, `pairs` inner first; a pair that only groups around one operand, or one
 *  chain of areas, becomes an operand standing for it, or for the chain's overlap or error. */
function chainsInsidePairs(reading: Reading, pairs: readonly [number, number][]): ChainItem[][] {
  return pairs.flatMap(([open, close]) => {
    const level = levelChains(reading, open + 1, close - 1);
    const [chain] = level.chains;
    if (!level.whole || chain === undefined || !standsAsGroup(reading, open, close)) return level.chains;
    const value = chainValue(chain, reading.formulaSheet);
    // One operand in brackets stands as it, a run writing no area included; a chain writing none is no operand.
    if (value !== null || chain.length === 1) reading.groups.set(open, { first: open, last: close, value, grouped: true });
    return level.chains;
  });
}

interface ChainWritten {
  first: number;
  last: number;
  text: string;
}

/** What a chain of two or more operands standing free is written as; null to leave it. A chain with a grouped operand
 *  is left inside square brackets, after a workbook prefix and before a column label. */
function writtenChain(reading: Reading, chain: readonly ChainItem[], bracketed: readonly boolean[]): ChainWritten | null {
  const { tokens } = reading;
  const [first, last] = [chain[0]?.first, chain.at(-1)?.last];
  if (chain.length < 2 || first === undefined || last === undefined || !standsFree(tokens, first, last)) return null;
  const labelled = bracketed[first] === true || isOther(tokens[first - 1], "]") || isOther(tokens[last + 1], "[");
  if (labelled && chain.some((item) => item.grouped)) return null;
  const value = chainValue(chain, reading.formulaSheet);
  return value === null ? null : { first, last, text: typeof value === "string" ? value : areaText(value) };
}

/** The runs of `chain` between its grouped operands, each a chain of its own. */
function runsBetweenGroups(chain: readonly ChainItem[]): ChainItem[][] {
  const parts: ChainItem[][] = [[]];
  chain.forEach((item) => (item.grouped ? parts.push([]) : parts.at(-1)?.push(item)));
  return parts;
}

/** What a chain is written as; where a chain with a grouped operand is left, its runs between them as chains of their own. */
function chainWrites(reading: Reading, chain: readonly ChainItem[], bracketed: readonly boolean[]): ChainWritten[] {
  const written = writtenChain(reading, chain, bracketed);
  if (written !== null) return [written];
  if (!chain.some((item) => item.grouped)) return [];
  return runsBetweenGroups(chain).flatMap((part) => writtenChain(reading, part, bracketed) ?? []);
}

/** The writes no other write takes in: a chain standing as an operand of a chain written around it goes with it. */
function outermost(writes: readonly ChainWritten[]): ChainWritten[] {
  const kept: ChainWritten[] = [];
  writes
    .toSorted((left, right) => left.first - right.first || right.last - left.last)
    .forEach((write) => write.first > (kept.at(-1)?.last ?? -1) && kept.push(write));
  return kept;
}

/** `body` (a formula without its `=`) with each intersection of written references written as its overlap. A pair of
 *  brackets that only groups around one chain is an operand of the chain around it, standing for that chain's overlap
 *  or error (`(A1 A1:B2) A1` is `A1`); a chain is intersected left to right, its first error answering. Inner pairs are
 *  read first, in one pass over the tokens as written. */
export function withIntersectionsWritten(body: string, formulaSheet: string, read?: readonly FormulaToken[], isFunctionName = ANY_NAME_CALLS): string {
  if (!body.includes(INTERSECTION_SPACE)) return body;
  const tokens = read ?? formulaTokens(body, SPREADSHEET_ERRORS);
  const pairs = bracketPairs(tokens);
  const reading: Reading = { tokens, runEnds: new Map(referenceRuns(tokens)), pairEnds: new Map(pairs), groups: new Map(), formulaSheet, isFunctionName };
  const chains = [...chainsInsidePairs(reading, pairs), ...levelChains(reading, 0, tokens.length - 1).chains];
  const bracketed = insideSquareBrackets(tokens);
  const writes = outermost(chains.flatMap((chain) => chainWrites(reading, chain, bracketed)));
  const replacements: Replacements = new Map(writes.map(({ first, last, text }) => [first, { last, text }]));
  return replacements.size === 0 ? body : withRunsReplaced(tokens, replacements);
}
