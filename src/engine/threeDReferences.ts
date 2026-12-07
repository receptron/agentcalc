/**
 * A reference across several sheets (`Jan:Mar!B2`, `'Jan:Mar'!B2:B5`): the same area on every sheet from the
 * first named to the last, in the workbook's tab order. Excel accepts one only as an argument of the functions
 * its page lists, which read it as the union of those areas; it is written as that union. Elsewhere it is an error:
 * #NAME? in brackets (Excel's parser takes no bracketed span), #REF! at the formula's top level, #VALUE! as any other
 * argument. Which spans stand alone is the range-operand classifier's to say (rangeOperands.ts); a span joined by `:`
 * to more is its chain's. This pass only reads each lone span's sheets and area. Pure.
 */

import { sheetIndexMatching } from "./sheetNames";
import { UNQUOTED_SHEET_NAME } from "./sheetReference";
import { formulaTokens, isOther, isWhitespace, type FormulaToken } from "./formulaTokens";
import { loneSheetSpans, type Extent } from "./rangeOperands";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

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

/** Where a lone span stands: a whole argument of a listed function, another argument, in brackets, or at the top. */
type SpanPlace = "listed argument" | "argument" | "brackets" | "top level";

/** The index of the bracket left open before `index`, or -1 at the top level. */
function enclosingOpen(tokens: readonly FormulaToken[], index: number): number {
  const depth = { level: 0 };
  return tokens.slice(0, index).findLastIndex((token) => {
    if (isOther(token, ")")) depth.level += 1;
    if (!isOther(token, "(")) return false;
    if (depth.level === 0) return true;
    depth.level -= 1;
    return false;
  });
}

/** The first token from `at` on, by `step`, that is no space, or undefined. */
function solidFrom(tokens: readonly FormulaToken[], at: number, step: 1 | -1): FormulaToken | undefined {
  const indices = Array.from({ length: step === 1 ? tokens.length - at : at + 1 }, (_, offset) => at + offset * step);
  const found = indices.find((index) => !isWhitespace(tokens[index] ?? { text: "" }));
  return found === undefined ? undefined : tokens[found];
}

/** Where the span at `extent` stands among `tokens`. */
function placeOf(tokens: readonly FormulaToken[], { first, last }: Extent): SpanPlace {
  const open = enclosingOpen(tokens, first);
  if (open === -1) return "top level";
  const call = tokens[open - 1];
  // A bracket after a call's own `)` holds the arguments of the LAMBDA it answers: `LAMBDA(r,SUM(r))(Jan:Mar!A1)`.
  if (call?.kind !== "word" && !isOther(call, ")")) return "brackets";
  const [before, after] = [solidFrom(tokens, first - 1, -1), solidFrom(tokens, last + 1, 1)];
  const whole = (isOther(before, "(") || isOther(before, ",")) && (isOther(after, ",") || isOther(after, ")"));
  return whole && SPAN_READERS.has(call?.text.toUpperCase() ?? "") ? "listed argument" : "argument";
}

const ERROR_AT: Readonly<Record<Exclude<SpanPlace, "listed argument">, string>> = { argument: VALUE_ERROR, brackets: NAME_ERROR, "top level": REF_ERROR };

/** The area on every sheet of the span, as one reference or a union; `#REF!` when an end names no sheet. */
function areasOfSpan(span: Span, sheetNames: readonly string[]): string {
  const [from, to] = [sheetIndexMatching(sheetNames, span.first), sheetIndexMatching(sheetNames, span.last)];
  if (from === -1 || to === -1) return REF_ERROR;
  const sheets = sheetNames.slice(Math.min(from, to), Math.max(from, to) + 1);
  const pieces = sheets.map((sheet) => `${quoted(sheet)}!${span.area}`);
  return pieces.length === 1 ? (pieces[0] ?? REF_ERROR) : `(${pieces.join(",")})`;
}

/** What one span is written as: its areas where a listed function reads it, else the error of where it stands. */
function writtenSpan(span: Span, place: SpanPlace, sheetNames: readonly string[]): string {
  const areas = areasOfSpan(span, sheetNames);
  return areas === REF_ERROR || place === "listed argument" ? areas : ERROR_AT[place];
}

interface Rewrite extends Extent {
  readonly text: string;
}

/** The rewrite of the lone span at `extent`, its spaces left out; undefined when it names no span the pass reads. */
function spanRewrite(tokens: readonly FormulaToken[], extent: Extent, sheetNames: readonly string[]): Rewrite | undefined {
  const written = tokens.slice(extent.first, extent.last + 1).filter((token) => !isWhitespace(token));
  const span = wholeSpan(written.map((token) => token.text).join(""));
  return span === null ? undefined : { ...extent, text: writtenSpan(span, placeOf(tokens, extent), sheetNames) };
}

/** `formula` with each reference across several sheets standing alone written as the areas it names, in
 *  `sheetNames`' order (the workbook's tabs), or the error of where it stands. String literals are left alone. */
export function withSheetSpansWritten(formula: string, sheetNames: readonly string[]): string {
  if (!formula.includes("!") || !formula.includes(":")) return formula;
  const tokens = formulaTokens(formula, SPREADSHEET_ERRORS);
  const rewrites = loneSheetSpans(tokens).flatMap((extent) => spanRewrite(tokens, extent, sheetNames) ?? []);
  if (rewrites.length === 0) return formula;
  const pieces: string[] = [];
  const cursor = { at: 0 };
  rewrites.forEach(({ first, last, text }) => {
    pieces.push(...tokens.slice(cursor.at, first).map((token) => token.text), text);
    cursor.at = last + 1;
  });
  pieces.push(...tokens.slice(cursor.at).map((token) => token.text));
  return pieces.join("");
}
