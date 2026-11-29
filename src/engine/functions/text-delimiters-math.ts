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
function allMatches(text: string, delimiters: string[]): Match[] {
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
 *  `matchEnd` the end of the text (the start, counting back) is one more delimiter. An empty
 *  delimiter matches at the start, or at the end counting back. */
function chosenMatch(text: string, search: DelimiterSearch): Match | null {
  const { delimiters, instance, ignoreCase, matchEnd } = search;
  const [haystack, needles] = ignoreCase ? [text.toLowerCase(), delimiters.map((delimiter) => delimiter.toLowerCase())] : [text, delimiters];
  const edge = instance > 0 ? { start: text.length, end: text.length } : { start: 0, end: 0 };
  if (needles.every((needle) => needle === "")) return instance > 0 ? { start: 0, end: 0 } : { start: text.length, end: text.length };
  const found = allMatches(haystack, needles);
  const matches = matchEnd ? (instance > 0 ? [...found, edge] : [edge, ...found]) : found;
  return (instance > 0 ? matches[instance - 1] : matches[matches.length + instance]) ?? null;
}

/** #VALUE! for an instance of 0 or one past the text's length; otherwise null. */
const instanceError = (text: string, instance: number): SpreadsheetError | null =>
  instance === 0 || Math.abs(instance) > Math.max(1, text.length) ? VALUE_ERROR : null;

/** TEXTBEFORE / TEXTAFTER: the text on `side` of the chosen delimiter, or `ifNotFound` (#N/A). */
export function textBeside(
  text: string,
  search: DelimiterSearch,
  side: "before" | "after",
  ifNotFound: string | SpreadsheetError = NA_ERROR,
): string | SpreadsheetError {
  // Excel answers empty text for empty text, before the delimiter or instance is looked at.
  if (text === "") return "";
  const error = instanceError(text, search.instance);
  if (error) return error;
  const match = chosenMatch(text, search);
  if (!match) return ifNotFound;
  return side === "before" ? text.slice(0, match.start) : text.slice(match.end);
}
