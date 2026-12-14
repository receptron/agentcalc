/**
 * Whether a formula's number is a date to show as one, when its cell has no format of its own.
 * Excel decides from where the number came from, not from its size: a formula that starts with
 * a date function, or whose first reference is a date, shows a date; a sum that happens to land
 * on 52345 does not. Taking the size alone turned ordinary totals into 2043 dates.
 */

import { findCellRefs } from "./expressionText";
import { FUNCTION_NAME_SOURCE } from "./functionName";
import { isDateFormat } from "./formatter";
import { withUppercaseReferences } from "./referenceCase";

// The functions whose answer is a date serial. NOW is left out: it carries a time of day.
const DATE_FUNCTIONS: ReadonlySet<string> = new Set(["DATE", "DATE.RANGE", "TODAY", "EDATE", "EOMONTH", "WORKDAY", "WORKDAY.INTL", "DATEPARSE", "HOLIDAYS"]);
// Google Sheets' TO_PURE_NUMBER answers a number "with all formatting removed": never a date, whatever it reads.
const PLAIN_NUMBER_FUNCTIONS: ReadonlySet<string> = new Set(["TO_PURE_NUMBER"]);

// A call at the start of the formula, past any opening brackets, signs and spaces.
const LEADING_CALL = new RegExp(`^[\\s(+-]*(${FUNCTION_NAME_SOURCE})\\s*\\(`, "i");

/** What the date decision reads of a referenced cell: its own format, its formula if it has one,
 *  and the sheet that formula's references are read on. */
export interface DateCell {
  format: string;
  formula: string | null;
  sheet: string;
}

/** Looks up a reference (`A1`, `Data!A1`, `'My Sheet'!A1`) written on `sheet`. */
export type DateSource = (ref: string, sheet: string) => DateCell | null;

/** The function a formula body starts with — `DATE` in `DATE(…)+1` or `(DATE(…))` — or null. */
export function leadingCall(body: string): string | null {
  const name = LEADING_CALL.exec(body)?.[1];
  return name === undefined ? null : name.toUpperCase();
}

/** Whether a formula body (without its `=`) starts with a function whose answer is a date serial. */
export function startsWithDateFunction(body: string): boolean {
  const called = leadingCall(body);
  return called !== null && DATE_FUNCTIONS.has(called);
}

/** Decides whether a formula (with its leading `=`), written on a sheet, shows a date. */
export type DateDecision = (formula: string, sheet: string) => boolean;

/** The cell a formula's first reference names, with the key it is remembered by, or null. */
function firstReferenced(body: string, sheet: string, source: DateSource): { cell: DateCell; key: string } | null {
  const first = findCellRefs(body)[0]?.ref;
  const cell = first === undefined ? null : source(first, sheet);
  if (cell === null || first === undefined) return null;
  return { cell, key: `${cell.sheet}!${first.replace(/^.*!/, "").replace(/\$/g, "").toUpperCase()}` };
}

/**
 * Decides, over one unchanging `source`, whether a formula shows a date: it starts with a date
 * function, or its first reference is a date — by its format, or by its own formula, followed
 * until a cell repeats. Whether a referenced cell leads to a date depends on that cell alone, so
 * each is decided once: a running total down a column would otherwise walk the column per row.
 */
export function dateDecision(source: DateSource): DateDecision {
  const decided = new Map<string, boolean>();
  const following = new Set<string>();
  const cellShowsDate = (cell: DateCell, key: string): boolean => {
    if (isDateFormat(cell.format)) return true;
    if (cell.formula === null || following.has(key)) return false;
    const known = decided.get(key);
    if (known !== undefined) return known;
    following.add(key);
    const answer = decide(cell.formula, cell.sheet);
    following.delete(key);
    decided.set(key, answer);
    return answer;
  };
  const decide: DateDecision = (formula, sheet) => {
    const body = withUppercaseReferences(formula.replace(/^=/, ""));
    if (startsWithDateFunction(body)) return true;
    const called = leadingCall(body);
    if (called !== null && PLAIN_NUMBER_FUNCTIONS.has(called)) return false;
    const referenced = firstReferenced(body, sheet, source);
    return referenced !== null && cellShowsDate(referenced.cell, referenced.key);
  };
  return decide;
}

/** Whether the formula (with its leading `=`), written on `sheet`, shows a date; see `dateDecision`. */
export function formulaShowsDate(formula: string, sheet: string, source: DateSource): boolean {
  return dateDecision(source)(formula, sheet);
}
