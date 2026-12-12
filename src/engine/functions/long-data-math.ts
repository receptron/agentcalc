/**
 * How ANOVA.RM and MANOVA read their data: observations a row apart (long format), numbers to analyse and
 * labels that say which subject, level or group each belongs to. Lengths that differ are #N/A, the first
 * error cell is the answer, an observation with a blank anywhere is left out, numbers that are text or a
 * logical are #VALUE!, and labels are numbers or text (TRUE and FALSE as 1 and 0). Pure.
 */

import { NA_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { cellIdentity } from "./array-functions-math";
import { firstErrorCell } from "./completeRows";
import { labelOf, type Label } from "./metric-pairs-math";

type Read<T> = T | SpreadsheetError;

/** Observations: each one's numbers and its labels, one label per label list. */
export interface LongData {
  numbers: number[][];
  labels: Label[][];
}

const isBlank = (cell: CellValue | undefined): boolean => cell === undefined || cell === "";

/** The observations of `rows` (each observation's numbers) and `labelLists` (one list per label, an entry
 *  per observation). */
export function longData(rows: readonly (readonly CellValue[])[], labelLists: readonly (readonly CellValue[])[]): Read<LongData> {
  const failed = firstErrorCell(rows.map((row) => [...row])) ?? firstErrorCell(labelLists.map((list) => [...list]));
  if (failed) return failed;
  if (labelLists.some((list) => list.length !== rows.length)) return NA_ERROR;
  const kept = rows.flatMap((row, index) => (row.some(isBlank) || labelLists.some((list) => isBlank(list[index])) ? [] : [index]));
  const numbers = kept.map((index) => rows[index] ?? []);
  if (!numbers.every((row) => row.every((cell) => typeof cell === "number"))) return VALUE_ERROR;
  const labels = labelLists.map((list) => kept.map((index) => labelOf(list[index] ?? "")));
  if (!labels.every((list) => list.every((label): label is Label => label !== null))) return VALUE_ERROR;
  return {
    numbers: numbers.map((row) => row.filter((cell): cell is number => typeof cell === "number")),
    labels: labels.map((list) => list.filter((label): label is Label => label !== null)),
  };
}

/** Each label's index among the distinct labels in their first order, matched as UNIQUE matches cells. */
export function labelCodes(labels: readonly Label[]): { codes: number[]; count: number } {
  const at = new Map<string, number>();
  const codes = labels.map((label) => {
    const identity = cellIdentity(label);
    const known = at.get(identity) ?? at.size;
    at.set(identity, known);
    return known;
  });
  return { codes, count: at.size };
}
