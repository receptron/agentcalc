/**
 * A coefficient table as statsmodels' summaries lay it out: per coefficient its standard error, the
 * test statistic, its two-sided p and the 95% interval, from the normal distribution (z) or from
 * Student's t over the residual degrees of freedom (t). A value with no finite answer, because it
 * divides by a standard error of 0 or one that does not exist, is #DIV/0!.
 */

import { DIV_ZERO_ERROR } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { doubledStudentTail, normalUpperQuantile, normalUpperTail } from "./distribution-math";
import { timesPowerOfTwo } from "./scaledNumber";
import { endsAround, studentReach, upperCritical } from "./student-reach-math";

// The interval statsmodels' conf_int() gives by default: 95%, so 2.5% in each tail.
const TAIL_SHARE = 0.025;

/** The reference distribution of the test statistic: the normal (df null) or Student's t over df. */
export interface Reference {
  df: number | null;
}

export const finiteOrDivZero = (value: number): CellValue => (Number.isFinite(value) ? value : DIV_ZERO_ERROR);

/** Twice the reference's upper tail at s; the t's doubled before its last rounding where that is subnormal. */
function twoSidedTail({ df }: Reference, statistic: number): number {
  if (df === null) return 2 * normalUpperTail(statistic);
  return df > 0 ? doubledStudentTail(statistic, df) : Number.NaN;
}

/** The interval's half-width for a standard error: its upper quantile times the error, from logs where a t quantile is
 *  past the largest double. */
const reachOf = ({ df }: Reference, error: number): number => {
  if (df === null) return normalUpperQuantile(TAIL_SHARE) * error;
  return df > 0 ? studentReach(upperCritical(TAIL_SHARE, df), error) : Number.NaN;
};

/** The header after the dependent variable's name: z or t by the reference. */
const testedHeader = ({ df }: Reference): CellValue[] => {
  const name = df === null ? "z" : "t";
  return ["coef", "std err", name, `P>|${name}|`, "[0.025", "0.975]"];
};

/** One coefficient's row: name, coefficient, standard error, statistic, p and the interval. */
export function testedRow(name: CellValue, coefficient: number, error: number, reference: Reference): CellValue[] {
  if (!Number.isFinite(error))
    return [
      name,
      coefficient,
      ...testedHeader(reference)
        .slice(1)
        .map(() => DIV_ZERO_ERROR),
    ];
  const statistic = coefficient / error;
  const p = Number.isFinite(statistic) ? twoSidedTail(reference, Math.abs(statistic)) : Number.NaN;
  const reach = error === 0 ? 0 : reachOf(reference, error);
  return [name, coefficient, error, ...[statistic, p].map(finiteOrDivZero), ...endsAround(coefficient, reach, finiteOrDivZero)];
}

// A tested row's cells that carry x's units: the coefficient, its error and the interval's two ends.
const DIMENSIONAL_CELLS = new Set([1, 2, 5, 6]);

/** A row found over x divided by 2^exponent, in x's own units: z, p and the ends come from the fit's units and each
 *  dimensional cell is converted alone, so one cell past the doubles leaves the others as they are. */
export const rowInColumnUnits = (row: readonly CellValue[], exponent: number): CellValue[] =>
  row.map((cell, k) => (DIMENSIONAL_CELLS.has(k) && typeof cell === "number" ? timesPowerOfTwo(cell, -exponent) : cell));

/** testedRow over a coefficient and error of x divided by 2^exponent, answered in x's units. */
export function testedRowInUnits(name: CellValue, coefficient: number, error: number, reference: Reference, exponent: number): CellValue[] {
  const row = rowInColumnUnits(testedRow(name, coefficient, error, reference), exponent);
  return row.map((cell, k) => (k > 1 && typeof cell === "number" ? finiteOrDivZero(cell) : cell));
}

/** One block of coefficient rows under its own header row, named as statsmodels names it (y, or y=class). */
export interface TestedBlock {
  name: CellValue;
  rows: CellValue[][];
}

/** Each block under its header row, then labelled rows padded to the table's width. */
export function testedBlocks(blocks: readonly TestedBlock[], labelled: [string, number][], reference: Reference): CellValue[][] {
  const header = testedHeader(reference);
  const blank = header.slice(1).map(() => "");
  return [...blocks.flatMap(({ name, rows }) => [[name, ...header], ...rows]), ...labelled.map(([label, value]) => [label, finiteOrDivZero(value), ...blank])];
}

/** The coefficient table under a header row, then labelled rows padded to its width. */
export const testedTable = (yName: CellValue, rows: CellValue[][], labelled: [string, number][], reference: Reference): CellValue[][] =>
  testedBlocks([{ name: yName, rows }], labelled, reference);
