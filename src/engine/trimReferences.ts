/**
 * Excel 365's trim-range references, written as the TRIMRANGE call each one is: a `.` before the range operator
 * trims the range's leading blank rows and columns (`A1.:A10`, mode 1), one after it the trailing ones
 * (`A1:.A10`, mode 2), and both dots both edges (`A1.:.A10`, mode 3). The ends are two cells, two columns
 * (`A:.A`) or two rows (`1:.1`), perhaps with `$` and a sheet named on the first. Left as written: a reference
 * continued by another `:` (a chain), ends of two kinds or past the grid, and a column end in a formula that
 * binds names, where the word may be a name. Pure.
 */

import { formulaTokens, isOther, type FormulaToken } from "./formulaTokens";
import { endKind, withRunsReplaced } from "./referenceRuns";
import { isOnExcelGrid } from "./excelGrid";
import { bindsNames } from "./rangeChainBounds";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

const MAYBE_TRIM = /\.:|:\./;
const DOT = ".";
const TRIM_LEADING = 1;
const TRIM_TRAILING = 2;
const TRIM_BOTH = 3;

/** One end of a trim reference: its text without the dot, whether a dot trims at it, and its last token. */
interface TrimEnd {
  text: string;
  dotted: boolean;
  last: number;
}

/** The end before the `:` at `colon`: a cell, column or row token, perhaps ending in the dot. */
function leftEnd(tokens: readonly FormulaToken[], colon: number): TrimEnd | null {
  const token = tokens[colon - 1];
  if (token?.kind !== "word" && token?.kind !== "number") return null;
  const dotted = token.text.endsWith(DOT);
  return { text: dotted ? token.text.slice(0, -DOT.length) : token.text, dotted, last: colon - 1 };
}

/** The end after the `:` at `colon`: a dot and a cell, column or row (`.A10`, `.1`), or one without the dot. */
function rightEnd(tokens: readonly FormulaToken[], colon: number): TrimEnd | null {
  const next = tokens[colon + 1];
  if (isOther(next, DOT)) {
    const token = tokens[colon + 2];
    return token?.kind === "word" ? { text: token.text, dotted: true, last: colon + 2 } : null;
  }
  if (next?.kind === "number" && next.text.startsWith(DOT)) return { text: next.text.slice(DOT.length), dotted: true, last: colon + 1 };
  return next?.kind === "word" || next?.kind === "number" ? { text: next.text, dotted: false, last: colon + 1 } : null;
}

/** The trim mode the dots name: 1 leading, 2 trailing, 3 both. */
const modeOf = (left: TrimEnd, right: TrimEnd): number => {
  if (left.dotted && right.dotted) return TRIM_BOTH;
  return left.dotted ? TRIM_LEADING : TRIM_TRAILING;
};

/** The first token of the reference whose left end is at `at`: its sheet's name when `Sheet!` stands before it. */
function referenceStart(tokens: readonly FormulaToken[], at: number): number {
  const sheet = tokens[at - 2];
  const named = sheet?.kind === "word" || sheet?.kind === "sheet";
  return named && isOther(tokens[at - 1], "!") ? at - 2 : at;
}

/** Whether the token before the reference continues it: another `:` (a chain), `!` or a `.`. */
const continuesBefore = (token: FormulaToken | undefined): boolean => isOther(token, ":") || isOther(token, "!") || isOther(token, DOT);

/** Whether the token after the reference continues it, or makes its last end a call's name (`A1:.LOG10(`). */
const continuesAfter = (token: FormulaToken | undefined): boolean => continuesBefore(token) || isOther(token, "(");

/** Whether two ends make a range of one kind on Excel's grid. */
function areOneKind(left: TrimEnd, right: TrimEnd, guardsWords: boolean): boolean {
  const kind = endKind(left.text);
  if (kind === null || kind !== endKind(right.text)) return false;
  if (guardsWords && kind === "column") return false;
  return isOnExcelGrid(left.text) && isOnExcelGrid(right.text);
}

/** The trim reference whose `:` is at `colon`, as its first and last token and the call it is written as. */
function trimReferenceAt(tokens: readonly FormulaToken[], colon: number, guardsWords: boolean): { first: number; last: number; text: string } | null {
  const [left, right] = [leftEnd(tokens, colon), rightEnd(tokens, colon)];
  if (left === null || right === null || !(left.dotted || right.dotted)) return null;
  if (!areOneKind(left, right, guardsWords)) return null;
  const first = referenceStart(tokens, left.last);
  if (continuesBefore(tokens[first - 1]) || continuesAfter(tokens[right.last + 1])) return null;
  const prefix = tokens
    .slice(first, left.last)
    .map((token) => token.text)
    .join("");
  const mode = modeOf(left, right);
  return { first, last: right.last, text: `TRIMRANGE(${prefix}${left.text}:${right.text},${mode},${mode})` };
}

/** `body` (a formula without its `=`) with each trim-range reference written as its TRIMRANGE call. */
export function withTrimReferencesAsCalls(body: string, read?: readonly FormulaToken[]): string {
  if (!MAYBE_TRIM.test(body)) return body;
  const tokens = read ?? formulaTokens(body, SPREADSHEET_ERRORS);
  const guardsWords = bindsNames(tokens);
  const replacements = new Map<number, { last: number; text: string }>();
  tokens.forEach((token, index) => {
    if (!isOther(token, ":")) return;
    const found = trimReferenceAt(tokens, index, guardsWords);
    if (found !== null) replacements.set(found.first, { last: found.last, text: found.text });
  });
  return replacements.size === 0 ? body : withRunsReplaced(tokens, replacements);
}
