/**
 * A reference across several sheets (`Jan:Mar!B2`, `'Jan:Mar'!B2:B5`): the same area on every sheet from the
 * first named to the last, in the workbook's tab order. Where a function Microsoft lists reads one (spanReach.ts
 * follows it there), it is written as the union of those areas; elsewhere as the error it ends as: #REF! read as a
 * value, #VALUE! passed as a reference to no reader, #NAME? in brackets. Which spans stand alone is the
 * range-operand classifier's to say (rangeOperands.ts); a span joined by `:` to more is its chain's. This pass only
 * reads each lone span's sheets and area. Pure.
 */

import { sheetIndexMatching } from "./sheetNames";
import { UNQUOTED_SHEET_NAME } from "./sheetReference";
import { formulaTokens, isWhitespace, type FormulaToken } from "./formulaTokens";
import { loneSheetSpans, type Extent } from "./rangeOperands";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";
import { withRunsReplaced } from "./referenceRuns";
import { spanEnd, type SpanEnd } from "./spanReach";

const QUOTED = String.raw`'(?:[^'\n]|'')+'`;
const NAME = String.raw`${QUOTED}|${UNQUOTED_SHEET_NAME}`;
const QUOTED_SPAN = String.raw`'((?:[^':\n]|'')+):((?:[^':\n]|'')+)'`;
const CELL = String.raw`\$?[A-Za-z]{1,3}\$?\d+`;
const AREA = String.raw`${CELL}(?::${CELL})?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?\d+:\$?\d+`;
const SPAN = new RegExp(String.raw`^(?:${QUOTED_SPAN}|(${NAME}):(${NAME}))!(${AREA})$`, "u");
// An unquoted name that is a cell reference is one: Excel writes such a sheet name in quotes.
const CELL_LIKE = /^\$?[A-Za-z]{1,3}\$?\d+$/;

const REF_ERROR = "#REF!";
const VALUE_ERROR = "#VALUE!";
const NAME_ERROR = "#NAME?";

/** The sheet name as the workbook spells it: a quoted name without its quotes, a doubled quote as one. */
const unquoted = (written: string): string => (written.startsWith("'") ? written.slice(1, -1).replaceAll("''", "'") : written);
const quoted = (name: string): string => `'${name.replaceAll("'", "''")}'`;

/** One 3-D reference: its sheets and its area. */
interface Span {
  first: string;
  last: string;
  area: string;
}

function spanOf(match: RegExpMatchArray): Span | null {
  const [, quotedFirst, quotedLast, plainFirst, plainLast, area = ""] = match;
  if (quotedFirst !== undefined && quotedLast !== undefined) return { first: quotedFirst.replaceAll("''", "'"), last: quotedLast.replaceAll("''", "'"), area };
  if (plainFirst === undefined || plainLast === undefined || CELL_LIKE.test(plainFirst) || CELL_LIKE.test(plainLast)) return null;
  return { first: unquoted(plainFirst), last: unquoted(plainLast), area };
}

/** The span `text` is, whole, or null. */
function wholeSpan(text: string): Span | null {
  const match = SPAN.exec(text);
  return match === null ? null : spanOf(match);
}

/** Whether `text`, whole, is a reference across sheets (`Jan:Mar!A1`, `'Jan:Mar'!A1:B2`), the form the rewrite reads. */
export const isSheetSpanReference = (text: string): boolean => wholeSpan(text.trim()) !== null;

const ERROR_AT: Readonly<Record<Exclude<SpanEnd, "read">, string>> = { value: REF_ERROR, reference: VALUE_ERROR, brackets: NAME_ERROR };

/** The area on every sheet of the span, as one reference or a union; `#REF!` when an end names no sheet. */
function areasOfSpan(span: Span, sheetNames: readonly string[]): string {
  const [from, to] = [sheetIndexMatching(sheetNames, span.first), sheetIndexMatching(sheetNames, span.last)];
  if (from === -1 || to === -1) return REF_ERROR;
  const sheets = sheetNames.slice(Math.min(from, to), Math.max(from, to) + 1);
  const pieces = sheets.map((sheet) => `${quoted(sheet)}!${span.area}`);
  return pieces.length === 1 ? (pieces[0] ?? REF_ERROR) : `(${pieces.join(",")})`;
}

/** What one span is written as: its areas where a listed function reads it, else the error of where it ends. */
function writtenSpan(span: Span, end: SpanEnd, sheetNames: readonly string[]): string {
  const areas = areasOfSpan(span, sheetNames);
  return areas === REF_ERROR || end === "read" ? areas : ERROR_AT[end];
}

interface Rewrite extends Extent {
  readonly text: string;
}

/** The span at `extent`, its spaces left out, and where it ends; null when it names no span the pass reads. */
function spanAt(tokens: readonly FormulaToken[], extent: Extent): { span: Span; end: SpanEnd } | null {
  const written = tokens.slice(extent.first, extent.last + 1).filter((token) => !isWhitespace(token));
  const span = wholeSpan(written.map((token) => token.text).join(""));
  return span === null ? null : { span, end: spanEnd(tokens, extent, !span.area.includes(":")) };
}

/** The rewrite of the lone span at `extent`; undefined when it names no span the pass reads. */
function spanRewrite(tokens: readonly FormulaToken[], extent: Extent, sheetNames: readonly string[]): Rewrite | undefined {
  const found = spanAt(tokens, extent);
  return found === null ? undefined : { ...extent, text: writtenSpan(found.span, found.end, sheetNames) };
}

/** Whether every reference across several sheets standing alone in `formula` is read by a function that reads one,
 *  rather than answered with the error of where it stands. */
export function readsEverySpan(formula: string): boolean {
  if (!formula.includes("!") || !formula.includes(":")) return true;
  const tokens = formulaTokens(formula, SPREADSHEET_ERRORS);
  return loneSheetSpans(tokens).every((extent) => (spanAt(tokens, extent)?.end ?? "read") === "read");
}

/** `formula` with each reference across several sheets standing alone written as the areas it names, in
 *  `sheetNames`' order (the workbook's tabs), or the error of where it stands. String literals are left alone. */
export function withSheetSpansWritten(formula: string, sheetNames: readonly string[]): string {
  if (!formula.includes("!") || !formula.includes(":")) return formula;
  const tokens = formulaTokens(formula, SPREADSHEET_ERRORS);
  const rewrites = loneSheetSpans(tokens).flatMap((extent) => spanRewrite(tokens, extent, sheetNames) ?? []);
  return rewrites.length === 0 ? formula : withRunsReplaced(tokens, new Map(rewrites.map(({ first, last, text }) => [first, { last, text }])));
}
