/**
 * Pure lookup rules, separated from the range-reading handlers so they can be
 * unit-tested directly.
 */

import type { CellValue } from "../types";
import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { compareText } from "../textCollation";
import { lookupTextKey, type LookupTextRule } from "../lookupTextKey";
import { FOREIGN, approximateSearch, descendingScan, sortedSearch } from "./lookupSearch";
import { errorTypeNumber } from "./information-math";
import { isBlankElement } from "../blankElement";

/** The order the lookups sort by within one kind: numbers as numbers, two texts without regard to
 *  case (as the exact match compares them), FALSE before TRUE. Values of different kinds are never
 *  compared by the lookups (see `approximateMatchIndex`); they fall back to their text. */
export function compareLookupValues(left: CellValue, right: CellValue): number {
  if (typeof left === "number" && typeof right === "number") return left - right;
  if (typeof left === "boolean" && typeof right === "boolean") return Number(left) - Number(right);
  if (typeof left === "string" && typeof right === "string") return compareText(left, right);
  return String(left).localeCompare(String(right));
}

const SORTABLE_KINDS = new Set(["number", "string", "boolean"]);
const isSameKind = (left: LookupCell, right: LookupCell): boolean => typeof left === typeof right && SORTABLE_KINDS.has(typeof left);

/** A cell as the lookups read it: its value, or null for a blank cell (or a blank lookup value). */
export type LookupCell = CellValue | null;

/** How MATCH, VLOOKUP, HLOOKUP and LOOKUP order `cell` against `target` in an approximate search:
 *  the sign of (cell - target) when both are numbers, both texts or both logicals, else `FOREIGN`. A
 *  blank cell and an error are foreign to every target. */
export function classicOrder(cell: LookupCell, target: LookupCell): number {
  if (cell === null || target === null || !isSameKind(cell, target)) return FOREIGN;
  return Math.sign(compareLookupValues(cell, target));
}

/** The position an approximate match (MATCH 1 or -1, VLOOKUP and HLOOKUP with TRUE, LOOKUP) finds,
 *  as Excel's search finds it, unsorted lists included: a binary search ascending (`order` 1), a
 *  scan descending (-1). Only values of the target's kind count; the others and errors are passed
 *  over (`MATCH(9.99E+307,A:A)` finds the last number among text). -1 for none. */
export function approximateMatchIndex(values: readonly LookupCell[], target: LookupCell, order: 1 | -1): number {
  const probe = (index: number): number => classicOrder(values[index] ?? null, target);
  return order === 1 ? approximateSearch(values.length, probe) : descendingScan(values.length, probe);
}

// XLOOKUP and XMATCH order values of different kinds by kind: numbers, texts, logicals, errors, blanks.
const KIND_RANKS: Readonly<Record<string, number>> = { number: 0, string: 1, boolean: 2 };
const ERROR_RANK = 3;
const BLANK_RANK = 4;
// The errors ERROR.TYPE numbers 1 to 7 keep their order; every later one ranks after them as one.
const LAST_ERROR_ORDER = 8;

const kindRank = (value: LookupCell): number => {
  if (value === null) return BLANK_RANK;
  return isSpreadsheetErrorValue(value) ? ERROR_RANK : (KIND_RANKS[typeof value] ?? BLANK_RANK);
};

const errorOrder = (value: CellValue): number => {
  const number = errorTypeNumber({ kind: "value", value });
  return typeof number === "number" ? Math.min(number, LAST_ERROR_ORDER) : LAST_ERROR_ORDER;
};

/** How XLOOKUP and XMATCH order `cell` against `target` (-1, 0 or 1): by kind first (a number before
 *  a text, a text before a logical, then errors in ERROR.TYPE order, then a blank), then by value. */
export function crossTypeOrder(cell: LookupCell, target: LookupCell): number {
  const [cellRank, targetRank] = [kindRank(cell), kindRank(target)];
  if (cellRank !== targetRank) return Math.sign(cellRank - targetRank);
  if (cell === null || target === null) return 0;
  if (cellRank === ERROR_RANK) return Math.sign(errorOrder(cell) - errorOrder(target));
  return Math.sign(compareLookupValues(cell, target));
}

/** Whether `item` is on `side` of `target` (-1 smaller, 1 larger) in XLOOKUP's order and nearer it
 *  than `best`, the candidate found so far (undefined for none); a tie keeps the one found first. */
export function isNearerOnSide(item: LookupCell, target: LookupCell, best: LookupCell | undefined, side: -1 | 1): boolean {
  if (crossTypeOrder(item, target) !== side) return false;
  return best === undefined || crossTypeOrder(best, item) === side;
}

/** XLOOKUP's and XMATCH's position in a binary search (search mode 2 ascending, -2 descending) for
 *  match mode `mode`: the equal cell the search reaches, else for -1 or 1 the neighbour on that side
 *  where the search ended; -1 for none. */
export function binarySearchIndex(values: readonly LookupCell[], target: LookupCell, mode: number, descending: boolean): number {
  const probe = (index: number): number => crossTypeOrder(values[index] ?? null, target);
  const ended = sortedSearch(values.length, descending, descending, probe);
  if (ended.found !== -1) return ended.found;
  if (mode !== -1 && mode !== 1) return -1;
  if ((mode === -1) !== descending) return ended.hi;
  return ended.lo < values.length ? ended.lo : -1;
}

/**
 * Interpret VLOOKUP/HLOOKUP's 4th argument (range_lookup): TRUE (or omitted) =
 * approximate match, FALSE = exact.
 *
 * The literal `TRUE` reaches the handler as the STRING `"TRUE"` — the evaluator
 * leaves bare words unquoted — so an accept-only-`true | 1 | "1"` check silently
 * fell back to exact match and returned `#N/A` for a valid approximate lookup
 * (#2360). Read it the way Excel coerces a logical instead: a boolean as-is, a
 * non-zero number as TRUE, and the words `TRUE` / `FALSE` (case-insensitive)
 * and `"1"` / `"0"` as their logical value. Anything else (blank, stray text)
 * is treated as FALSE, matching Excel's coercion of a blank range_lookup — and
 * so is a formula error, which is neither of the two logicals.
 */
export function isApproximateMatch(rangeLookup: CellValue): boolean {
  if (typeof rangeLookup === "boolean") return rangeLookup;
  if (typeof rangeLookup === "number") return rangeLookup !== 0;
  if (isSpreadsheetErrorValue(rangeLookup) || isBlankElement(rangeLookup)) return false;
  const normalized = rangeLookup.trim().toUpperCase();
  return normalized === "TRUE" || normalized === "1";
}

/** An exact match as the lookups find one: two texts as `rule` compares them; anything else only the
 *  same value of the same kind, so TRUE is not 1 and the number 10 is not the text "10", as in Excel. */
export function isSameLookupValue(item: CellValue, lookupValue: CellValue, rule: LookupTextRule): boolean {
  if (typeof item === "string" && typeof lookupValue === "string") return lookupTextKey(item, rule) === lookupTextKey(lookupValue, rule);
  return item === lookupValue;
}

/** An exact match where a blank may take part: a blank cell matches only a blank lookup value (which
 *  XLOOKUP and XMATCH keep, and the other lookups read as 0), never a 0 or an empty text. */
export const isSameLookupCell = (cell: LookupCell, lookupValue: LookupCell, rule: LookupTextRule): boolean =>
  cell === null || lookupValue === null ? cell === lookupValue : isSameLookupValue(cell, lookupValue, rule);

/** XLOOKUP's and XMATCH's match mode 3: the first text (the last, `direction` -1) that `matches`; a
 *  null text (a blank cell or an error) never does. -1 for none. */
export function firstMatchingText(texts: readonly (string | null)[], matches: (text: string) => boolean, direction: 1 | -1): number {
  const isMatch = (text: string | null): boolean => text !== null && matches(text);
  return direction === 1 ? texts.findIndex(isMatch) : texts.findLastIndex(isMatch);
}
