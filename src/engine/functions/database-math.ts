/**
 * The rules of Excel's database functions (DSUM, DCOUNT, DGET, …): which column the field names,
 * how one criteria cell tests a record, and which records a criteria range lets through.
 */

import type { DateOrder } from "../timeText";

import { parseCriteria } from "../criteriaMatching";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { snappedWhole } from "../digitCount";
import { compareText } from "../textCollation";
import { isBlankElement } from "../blankElement";
import { valueCriteria, valueCriteriaMatcher, type ValueCriteria } from "../criteriaValue";

/** One record of the database, its cells in column order. */
export type DatabaseRecord = CellValue[];

/** Whether the record at `index` (0 for the first record) meets one criteria cell. */
export type RecordTest = (record: DatabaseRecord, index: number) => boolean;

/** A criteria cell's text that compares (`>10`, `<>Apple`, `=Apple`) rather than being a beginning. */
const COMPARISON_START = /^[<>=]/;

/** Whether a database label is the one `name` names: equal as `=` finds two texts (case, width and
 *  kana folded; `"ＳＡＬＥＳ"` names `Sales`, `"ふるーつ"` names `フルーツ`). */
export const sameLabel = (label: CellValue, name: string): boolean => compareText(String(label), name) === 0;

/** The column of `labels` that `field` names: a label, matched as `sameLabel` matches, or a 1-based column
 *  number (read as `snappedWhole` reads it; a logical value as its number, so TRUE is the first column, not
 *  a column labelled TRUE). Null when the field is left out; #VALUE! when it names no column. */
export function fieldColumn(labels: CellValue[], field: CellValue | null): number | null | SpreadsheetError {
  if (field === null) return null;
  if (isSpreadsheetErrorValue(field)) return field;
  if (typeof field === "boolean") return fieldColumn(labels, Number(field));
  if (typeof field === "number") {
    const column = snappedWhole(field) - 1;
    return column >= 0 && column < labels.length ? column : VALUE_ERROR;
  }
  if (typeof field !== "string" || field === "") return VALUE_ERROR;
  const column = labels.findIndex((label) => sameLabel(label, field));
  return column >= 0 ? column : VALUE_ERROR;
}

/** The column a criteria label names in the database, or null when it names none (a blank label
 *  among them), which makes the cells under it computed criteria. */
export function criteriaColumn(labels: CellValue[], criteriaLabel: CellValue): number | null {
  if (criteriaLabel === "") return null;
  const column = labels.findIndex((label) => sameLabel(label, String(criteriaLabel)));
  return column >= 0 ? column : null;
}

/** A criteria text naming an error (`#N/A`, `=#N/A`, `<>#N/A`), read as COUNTIF reads it: the cells holding
 *  that error, or every other cell; null for any other text (a logical's name keeps its text reading). */
function errorCriteria(criterion: string): ValueCriteria | null {
  const read = valueCriteria(criterion);
  return read && typeof read.target !== "boolean" ? read : null;
}

/** How a criteria cell under a field's label tests that field's value: a number or logical value
 *  matches equal values; an error matches the cells holding that error, as COUNTIF reads an error
 *  criteria (Excel does not answer the error: `=Apple` there, #NAME?, makes DSUM 0); text that begins
 *  with `<`, `>` or `=` compares as SUMIFS does; other text matches values that begin with it, as Excel
 *  documents. Null for a blank cell or blank element, which sets no condition. */
export function valueTest(criterion: CellValue, dateOrder: DateOrder): ((value: CellValue) => boolean) | null {
  if (criterion === "" || isBlankElement(criterion)) return null;
  if (isSpreadsheetErrorValue(criterion)) return valueCriteriaMatcher({ target: criterion.code, negated: false });
  if (typeof criterion === "boolean") return (value) => value === criterion;
  if (typeof criterion === "number") return parseCriteria(String(criterion), dateOrder);
  const namedError = errorCriteria(criterion);
  if (namedError) return valueCriteriaMatcher(namedError);
  if (COMPARISON_START.test(criterion)) return parseCriteria(criterion, dateOrder);
  return parseCriteria(`${criterion}*`, dateOrder);
}

/** Whether a computed criteria's answer for a record lets it through: TRUE, or a number other than
 *  0, as IF reads a condition. Text, an error or a blank lets nothing through. */
export const computedAnswerPasses = (answer: CellValue): boolean => answer === true || (typeof answer === "number" && answer !== 0 && !Number.isNaN(answer));

/** The indexes of the records that meet every test of any one alternative (a criteria row). */
export function matchingRecords(records: DatabaseRecord[], alternatives: RecordTest[][]): number[] {
  return records.flatMap((record, index) => (alternatives.some((tests) => tests.every((test) => test(record, index))) ? [index] : []));
}
