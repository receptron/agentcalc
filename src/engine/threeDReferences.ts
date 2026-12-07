/**
 * A reference across several sheets (`Jan:Mar!B2`, `'Jan:Mar'!B2:B5`): the same area on every sheet from the
 * first named to the last, in the workbook's tab order. Excel accepts one only as an argument of the functions
 * its page lists, which read it as the union of those areas; it is written as that union. Pure.
 */

import { sheetIndexMatching } from "./sheetNames";
import { UNQUOTED_SHEET_NAME } from "./sheetReference";
import { NAME_CHARACTERS } from "./nameCharacters";

// Microsoft's "Create a reference to the same cell range on multiple worksheets", with the older names of the
// listed STDEV.S, STDEV.P, VAR.S and VAR.P.
const SPAN_READERS = new Set([
  "SUM",
  "AVERAGE",
  "AVERAGEA",
  "COUNT",
  "COUNTA",
  "HARMEAN",
  "KURT",
  "LARGE",
  "MAX",
  "MAXA",
  "MEDIAN",
  "MIN",
  "MINA",
  "PERCENTILE",
  "PERCENTILE.EXC",
  "PERCENTILE.INC",
  "PERCENTRANK",
  "PERCENTRANK.EXC",
  "PERCENTRANK.INC",
  "QUARTILE",
  "QUARTILE.EXC",
  "QUARTILE.INC",
  "PRODUCT",
  "RANK",
  "RANK.EQ",
  "RANK.AVG",
  "SKEW",
  "SMALL",
  "STDEV.S",
  "STDEV.P",
  "STDEVA",
  "STDEVPA",
  "TRIMMEAN",
  "VAR.S",
  "VAR.P",
  "VARA",
  "VARPA",
  "STDEV",
  "STDEVP",
  "VAR",
  "VARP",
]);

const QUOTED = String.raw`'(?:[^'\n]|'')+'`;
const NAME = String.raw`${QUOTED}|${UNQUOTED_SHEET_NAME}`;
const QUOTED_SPAN = String.raw`'((?:[^':\n]|'')+):((?:[^':\n]|'')+)'`;
const CELL = String.raw`\$?[A-Za-z]{1,3}\$?\d+`;
const AREA = String.raw`${CELL}(?::${CELL})?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?\d+:\$?\d+`;
// An error literal is no sheet name: `#N/A:Sheet2!A2` is that error beside a range operator, not a span from sheet `A`.
const SPAN = new RegExp(String.raw`(?<![${NAME_CHARACTERS}$'!:#])(?<!#N\/)(?:${QUOTED_SPAN}|(${NAME}):(${NAME}))!(${AREA})(?![${NAME_CHARACTERS}$(!:])`, "gu");
// A quoted sheet name is kept, so a `"` inside it is not read as a string literal; a string literal is blanked.
const QUOTED_NAME_OR_LITERAL = /'(?:[^']|'')*'|"(?:[^"]|"")*"?/g;
// An unquoted name that is a cell reference is one: Excel writes such a sheet name in quotes.
const CELL_LIKE = /^\$?[A-Za-z]{1,3}\$?\d+$/;
const NAME_BEFORE = /([A-Za-z][A-Za-z0-9.]*)\s*$/;

const REF_ERROR = "#REF!";
const VALUE_ERROR = "#VALUE!";

/** The sheet name as the workbook spells it: a quoted name without its quotes, a doubled quote as one. */
const unquoted = (written: string): string => (written.startsWith("'") ? written.slice(1, -1).replaceAll("''", "'") : written);
const quoted = (name: string): string => `'${name.replaceAll("'", "''")}'`;

/** Whether `text`, whole, is a reference across sheets (`Jan:Mar!A1`, `'Jan:Mar'!A1:B2`), the form the rewrite reads. */
export function isSheetSpanReference(text: string): boolean {
  const trimmed = text.trim();
  const [match] = trimmed.matchAll(SPAN);
  return match !== undefined && match.index === 0 && match[0].length === trimmed.length && spanOf(match) !== null;
}

/** One 3-D reference found in a formula. */
interface Span {
  at: number;
  length: number;
  first: string;
  last: string;
  area: string;
}

function spanOf(match: RegExpMatchArray): Span | null {
  const [whole, quotedFirst, quotedLast, plainFirst, plainLast, area = ""] = match;
  if (quotedFirst !== undefined && quotedLast !== undefined)
    return { at: match.index ?? 0, length: whole.length, first: quotedFirst.replaceAll("''", "'"), last: quotedLast.replaceAll("''", "'"), area };
  if (plainFirst === undefined || plainLast === undefined || CELL_LIKE.test(plainFirst) || CELL_LIKE.test(plainLast)) return null;
  return { at: match.index ?? 0, length: whole.length, first: unquoted(plainFirst), last: unquoted(plainLast), area };
}

/** Where the bracket enclosing `index` opens in `blanked`, or -1 at the top level. */
function enclosingOpen(blanked: string, index: number): number {
  const depth = { level: 0 };
  const found = Array.from(blanked.slice(0, index)).findLastIndex((char) => {
    if (char === ")") depth.level += 1;
    if (char !== "(") return false;
    if (depth.level === 0) return true;
    depth.level -= 1;
    return false;
  });
  return found;
}

/** Whether the span is a whole argument of a function that reads a 3-D reference. */
function readByListedFunction(blanked: string, span: Span): boolean {
  const before = blanked.slice(0, span.at).trimEnd();
  const after = blanked.slice(span.at + span.length).trimStart();
  if (!/[(,]$/.test(before) || !/^[,)]/.test(after)) return false;
  const open = enclosingOpen(blanked, span.at);
  const name = open === -1 ? undefined : NAME_BEFORE.exec(blanked.slice(0, open))?.[1];
  return name !== undefined && SPAN_READERS.has(name.toUpperCase());
}

/** The area on every sheet of the span, as one reference or a union; `#REF!` when an end names no sheet. */
function areasOfSpan(span: Span, sheetNames: readonly string[]): string {
  const [from, to] = [sheetIndexMatching(sheetNames, span.first), sheetIndexMatching(sheetNames, span.last)];
  if (from === -1 || to === -1) return REF_ERROR;
  const sheets = sheetNames.slice(Math.min(from, to), Math.max(from, to) + 1);
  const pieces = sheets.map((sheet) => `${quoted(sheet)}!${span.area}`);
  return pieces.length === 1 ? (pieces[0] ?? REF_ERROR) : `(${pieces.join(",")})`;
}

/** What one span is written as: its areas where a listed function reads it, `#VALUE!` anywhere else. */
function writtenSpan(blanked: string, span: Span, sheetNames: readonly string[]): string {
  const areas = areasOfSpan(span, sheetNames);
  return areas === REF_ERROR || readByListedFunction(blanked, span) ? areas : VALUE_ERROR;
}

/** `formula` with each reference across several sheets written as the areas it names, in `sheetNames`' order
 *  (the workbook's tabs). String literals are left alone. */
export function withSheetSpansWritten(formula: string, sheetNames: readonly string[]): string {
  if (!formula.includes("!") || !formula.includes(":")) return formula;
  const outsideText = formula.replace(QUOTED_NAME_OR_LITERAL, (piece) => (piece.startsWith('"') ? " ".repeat(piece.length) : piece));
  const spans = [...outsideText.matchAll(SPAN)].map(spanOf).filter((span): span is Span => span !== null);
  if (spans.length === 0) return formula;
  const blanked = outsideText.replace(QUOTED_NAME_OR_LITERAL, (piece) => " ".repeat(piece.length));
  const pieces: string[] = [];
  const cursor = { at: 0 };
  spans.forEach((span) => {
    pieces.push(formula.slice(cursor.at, span.at), writtenSpan(blanked, span, sheetNames));
    cursor.at = span.at + span.length;
  });
  pieces.push(formula.slice(cursor.at));
  return pieces.join("");
}
