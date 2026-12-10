/**
 * What a pivot draws when its source keeps no row, as Excel's PivotTable draws it with no data: the field
 * headers and an empty grand total, no error. Laid out as the drawn table is (pivotFormula.ts) with no item:
 * the column fields named above one grand total column per value field, then the row naming the row and value
 * fields, then the grand total row with blank values. Totals are labelled as GROUPBY and PIVOTBY label them. Pure.
 */

import { GRAND_TOTAL_LABEL, TOTAL_LABEL } from "./functions/groupByLabels";

export interface PivotFields {
  rows: readonly string[];
  columns: readonly string[];
  values: readonly string[];
}

/** The label of the total over `fields`: the only total, or the grand total beside subtotals. */
const totalOver = (fields: readonly string[]): string => (fields.length > 1 ? GRAND_TOTAL_LABEL : TOTAL_LABEL);

/** `row` filled out with blanks to `width`. */
const padded = (row: readonly string[], width: number): string[] => [...row, ...Array.from({ length: Math.max(0, width - row.length) }, () => "")];

const blanks = (count: number): string[] => Array.from({ length: count }, () => "");

/** The rows above the field-naming row: the column fields' names, then a row per column field, the first holding each value field's grand total label. */
function columnHeaderRows(fields: PivotFields, width: number): string[][] {
  const keys = blanks(fields.rows.length);
  const levels = fields.columns.map((_, level) => (level === 0 ? [...keys, ...fields.values.map(() => totalOver(fields.columns))] : []));
  return [[...keys, ...fields.columns], ...levels].map((row) => padded(row, width));
}

/** The table an empty pivot over `fields` draws, row by row; nothing when it has no row field or no value field. */
export function emptyPivotShell(fields: PivotFields): string[][] {
  if (fields.rows.length === 0 || fields.values.length === 0) return [];
  const width = fields.rows.length + Math.max(fields.values.length, fields.columns.length);
  const named = padded([...fields.rows, ...fields.values], width);
  const total = padded([totalOver(fields.rows)], width);
  return [...(fields.columns.length === 0 ? [] : columnHeaderRows(fields, width)), named, total];
}

/** Text as a formula's string constant. */
export const textConstant = (text: string): string => `"${text.replaceAll('"', '""')}"`;

/** Rows of text as a formula's array constant, `{"a","b";"c","d"}`. */
export const arrayConstant = (rows: readonly (readonly string[])[]): string => `{${rows.map((row) => row.map(textConstant).join(",")).join(";")}}`;
