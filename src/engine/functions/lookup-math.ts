/**
 * Pure lookup rules, separated from the range-reading handlers so they can be
 * unit-tested directly.
 */

import type { CellValue } from "../types";
import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { compareText } from "../textCollation";
import { lookupTextKey, type LookupTextRule } from "../lookupTextKey";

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
const isSameKind = (left: CellValue, right: CellValue): boolean => typeof left === typeof right && SORTABLE_KINDS.has(typeof left);

interface ApproximateScan {
  found: number;
  passed: boolean;
}

/** The position an approximate match (MATCH 1 or -1, VLOOKUP and HLOOKUP with TRUE) finds over
 *  values sorted ascending (`order` 1) or descending (-1): the last value on the target's side
 *  before the first one past it, -1 for none. Only values of the target's kind (number, text,
 *  logical) count; one of another kind or an error is passed over, as Excel's search passes it
 *  over (`MATCH(9.99E+307,A:A)` finds the last number among text). */
export function approximateMatchIndex(values: readonly CellValue[], target: CellValue, order: 1 | -1): number {
  const start: ApproximateScan = { found: -1, passed: false };
  return values.reduce<ApproximateScan>((scan, value, index) => {
    if (scan.passed || !isSameKind(value, target)) return scan;
    return compareLookupValues(value, target) * order <= 0 ? { ...scan, found: index } : { ...scan, passed: true };
  }, start).found;
}

/** Whether `item` is on `side` of `target` (-1 smaller, 1 larger) and nearer it than `best`, the
 *  candidate found so far (undefined for none). Only a value beside one of its own kind — number,
 *  text or logical — is a candidate; a tie keeps the one found first. */
export function isNearerOnSide(item: CellValue, target: CellValue, best: CellValue | undefined, side: -1 | 1): boolean {
  if (!isSameKind(item, target)) return false;
  if (Math.sign(compareLookupValues(item, target)) !== side) return false;
  return best === undefined || Math.sign(compareLookupValues(best, item)) === side;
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
  if (isSpreadsheetErrorValue(rangeLookup)) return false;
  const normalized = rangeLookup.trim().toUpperCase();
  return normalized === "TRUE" || normalized === "1";
}

/** An exact match as the lookups find one: two texts as `rule` compares them; anything else as
 *  loosely as before (`"10"` matches 10). */
export const isSameLookupValue = (item: CellValue, lookupValue: CellValue, rule: LookupTextRule): boolean =>
  typeof item === "string" && typeof lookupValue === "string" ? lookupTextKey(item, rule) === lookupTextKey(lookupValue, rule) : item == lookupValue;
