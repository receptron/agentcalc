/**
 * A COUNTIF-family criteria that names a logical or an error value. Excel reads such a criteria as
 * that value, not as text: an error (`B1` holding #N/A, or `"<>"&B1`, which is #N/A too) counts the
 * cells holding the same error, `"TRUE"` / `"=true"` the logical TRUE cells and not the text "TRUE",
 * and `"<>TRUE"` / `"<>#N/A"` every other cell, a blank one included. Pure.
 */
import { isSpreadsheetErrorValue, type SpreadsheetError, type SpreadsheetErrorCode } from "./spreadsheet-errors";
import type { CellValue } from "./types";

/** The value a criteria tests cells against, and whether it counts the cells that differ. */
export interface ValueCriteria {
  target: boolean | SpreadsheetErrorCode;
  negated: boolean;
}

// The error names Excel reads in a criteria's text, as it reads them typed into a cell.
const NAMED_ERRORS: readonly SpreadsheetErrorCode[] = ["#NULL!", "#DIV/0!", "#VALUE!", "#REF!", "#NAME?", "#NUM!", "#N/A"];

const LOGICAL_NAMES: Readonly<Record<string, boolean>> = { TRUE: true, FALSE: false };

// The operators that test equality, and those that test the opposite; any other leaves text matching.
const EQUALITY_OPERATORS = new Set(["", "=", "=="]);
const INEQUALITY_OPERATORS = new Set(["<>", "!="]);
const LEADING_OPERATOR = /^([><=!]*)([\s\S]*)$/;

/** The logical or error value `text` names, in any case; undefined for any other text. */
function namedValue(text: string): boolean | SpreadsheetErrorCode | undefined {
  const upper = text.toUpperCase();
  return LOGICAL_NAMES[upper] ?? NAMED_ERRORS.find((code) => code === upper);
}

/** A criteria written as text: an equality or inequality operator, if any, before a named value. */
function textValueCriteria(text: string): ValueCriteria | null {
  const [, operator = "", operand = ""] = LEADING_OPERATOR.exec(text) ?? [];
  const negated = INEQUALITY_OPERATORS.has(operator);
  if (!negated && !EQUALITY_OPERATORS.has(operator)) return null;
  const target = namedValue(operand);
  return target === undefined ? null : { target, negated };
}

/** The value a criteria tests against when it is a logical, an error or text naming one; null otherwise. */
export function valueCriteria(criteria: CellValue | SpreadsheetError): ValueCriteria | null {
  if (isSpreadsheetErrorValue(criteria)) return { target: criteria.code, negated: false };
  if (typeof criteria === "boolean") return { target: criteria, negated: false };
  return typeof criteria === "string" ? textValueCriteria(criteria) : null;
}

/** Whether a cell holds the criteria's value: the same logical, or an error of the same code. */
const holdsTarget = (target: boolean | SpreadsheetErrorCode, value: CellValue): boolean =>
  typeof target === "boolean" ? value === target : isSpreadsheetErrorValue(value) && value.code === target;

/** The matcher of a value criteria: the cells holding its value, or, negated, every other cell. */
export const valueCriteriaMatcher =
  ({ target, negated }: ValueCriteria) =>
  (value: CellValue): boolean =>
    holdsTarget(target, value) !== negated;
