/**
 * TEXTJOIN, TEXTBEFORE and TEXTAFTER over text already read.
 */

import { NA_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { MAX_TEXT_LENGTH } from "./text-characters-math";

/** TEXTJOIN: `pieces` joined, the delimiters taken in turn; empty pieces left out when `ignoreEmpty`. */
export function joinedText(delimiters: string[], ignoreEmpty: boolean, pieces: string[]): string | SpreadsheetError {
  const kept = ignoreEmpty ? pieces.filter((piece) => piece !== "") : pieces;
  const parts = kept.flatMap((piece, index) => (index === 0 ? [piece] : [delimiters[(index - 1) % Math.max(1, delimiters.length)] ?? "", piece]));
  const joined = parts.join("");
  return joined.length > MAX_TEXT_LENGTH ? VALUE_ERROR : joined;
}

/** Where a delimiter was found: the text before `start`, after `end`. */
interface Match {
  start: number;
  end: number;
}

export interface DelimiterSearch {
  delimiters: string[];
  instance: number;
  /** Whether instance_num was written: only then is it checked against the text's length. */
  instanceGiven: boolean;
  ignoreCase: boolean;
  matchEnd: boolean;
}

/** The earliest of `delimiters` at or after `from`, the first listed winning a tie. */
function nextMatch(text: string, delimiters: string[], from: number): Match | null {
  return delimiters
    .filter((delimiter) => delimiter !== "")
    .map((delimiter): Match => {
      const start = text.indexOf(delimiter, from);
      return { start, end: start + delimiter.length };
    })
    .filter((match) => match.start !== -1)
    .reduce<Match | null>((best, match) => (best === null || match.start < best.start ? match : best), null);
}

/** Every non-overlapping match, from the start. */
export function allMatches(text: string, delimiters: string[]): Match[] {
  const matches: Match[] = [];
  const cursor = { at: 0 };
  while (cursor.at <= text.length) {
    const match = nextMatch(text, delimiters, cursor.at);
    if (!match) break;
    matches.push(match);
    cursor.at = match.end;
  }
  return matches;
}

/** The match `instance` picks (negative counts from the end), or null when there is none. With
 *  `matchEnd` the edge the search runs toward is one more delimiter: the end of the text counting
 *  forward, its start counting back. */
function chosenMatch(text: string, search: DelimiterSearch): Match | null {
  const { delimiters, instance, ignoreCase, matchEnd } = search;
  const [haystack, needles] = ignoreCase ? [text.toLowerCase(), delimiters.map((delimiter) => delimiter.toLowerCase())] : [text, delimiters];
  const found = allMatches(haystack, needles);
  if (instance > 0) return (matchEnd ? [...found, { start: text.length, end: text.length }] : found)[instance - 1] ?? null;
  const matches = matchEnd ? [{ start: 0, end: 0 }, ...found] : found;
  return matches[matches.length + instance] ?? null;
}

/** An empty delimiter, alone or among others, matches at once: at the start, or at the end counting back. */
const immediateMatch = (text: string, search: DelimiterSearch): Match | null =>
  search.delimiters.includes("") ? (search.instance > 0 ? { start: 0, end: 0 } : { start: text.length, end: text.length }) : null;

/** Whether a written instance lies past the text's length, or every delimiter is longer than the
 *  text (Excel: `TEXTAFTER("del","deli",1)` is #VALUE!). A left-out instance is never checked. */
function outsideText(text: string, search: DelimiterSearch): boolean {
  const shortest = Math.min(...search.delimiters.map((delimiter) => delimiter.length));
  return search.instanceGiven && (Math.abs(search.instance) > text.length || shortest > text.length);
}

/** TEXTBEFORE / TEXTAFTER: the text on `side` of the chosen delimiter, or `ifNotFound` (#N/A). Empty
 *  text is searched like any other: Excel answers `TEXTAFTER(B2,"-")` with B2 blank #N/A, not "". */
export function textBeside(
  text: string,
  search: DelimiterSearch,
  side: "before" | "after",
  ifNotFound: string | SpreadsheetError = NA_ERROR,
): string | SpreadsheetError {
  if (search.instance === 0) return VALUE_ERROR;
  const immediate = immediateMatch(text, search);
  if (!immediate && outsideText(text, search)) return VALUE_ERROR;
  const match = immediate ?? chosenMatch(text, search);
  if (!match) return ifNotFound;
  return side === "before" ? text.slice(0, match.start) : text.slice(match.end);
}
